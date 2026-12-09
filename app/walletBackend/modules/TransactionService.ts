/**
 * Handles the two-phase send flow: propose → confirm.
 *
 * sendTransaction clears the sync timer and runs propose and confirm with the
 * sync engine stopped (withSyncStopped), then restarts the timer via
 * SyncCoordinator.configure; the next tick launches the engine again. Swap
 * deposits run the same way. The inSend flag is exposed so the UI can gate
 * actions that must not run during a send.
 */
import { ChainNameEnum, SendJsonToTypeType } from '@app/AppState';
import RPCModule from '@app/RPCModule';
import { cate20DexBroadcastFill, cate20DexFullSignedOffer, cate20DexIntentReady,
  cate20DexNextNonce, cate20DexPublishedOffer, cate20DexSubmitIntent,
  parseCate20DexCompletedFill, parseCate20DexSignedOffer } from '@app/services/cate20Dex';
import type { Cate20DexClientFailure, Cate20DexFillSubmission,
  Cate20DexIntentSubmissionResult, Cate20DexOpenSignedOfferRow,
  Cate20DexReadyIntent } from '@app/services/cate20Dex';
import { parseCate20Intent } from '@app/services/cate20';
import SettingsFileImpl from '@app/services/SettingsFileImpl';
import { RPCSendProposeType } from '@app/walletBackend/types/RPCSendProposeType';
import { RPCSendType } from '@app/walletBackend/types/RPCSendType';
import { WalletBackendConfig } from '@app/walletBackend/config/WalletBackendConfig';
import { depositSpendsSourceAddress } from '@app/swap/depositRouting';
import {
  depositAfterDeshieldError,
  holdDeshield,
} from '@app/swap/depositAfterDeshield';
import { toFfiError } from '@app/walletBackend/ffi';
import type { FfiErrorCode } from '@app/walletBackend/ffi';
import { SyncCoordinator } from './SyncCoordinator';
import { withSyncStopped } from '@app/walletBackend/utils/syncBracket';
import { doSave } from '@app/walletBackend/utils/walletUtils';
import { Buffer } from 'buffer';

// What a swap deposit needs: where, how much, and the memo or source address
// rule that decides its shape.
export type SwapDepositArgs = {
  depositAddress: string;
  amountAtomic: number;
  memoBytes?: Uint8Array;
  viaSourceAddress?: boolean;
  shieldedMemoAddress?: string;
};

export type Cate20SendArgs = {
  source: string;
  ticker: string;
  amount: string;
  nonce: string;
  recipient: string;
};
export type Cate20DeployArgs = { source: string; ticker: string };
export type Cate20DexIntentArgs = {
  chain: ChainNameEnum;
  source: string;
  ticker: string;
  amount: string;
  priceCatemoto: string;
  expiryHeight: number;
  anchorCatemoto: string;
};
export type Cate20DexIntentCreationResult = Cate20DexIntentSubmissionResult |
  { kind: 'error'; code: FfiErrorCode };
export type Cate20DexTradeArgs = { chain: ChainNameEnum; source: string; id: string };
export type Cate20DexTradeResult<K extends string, T> =
  | { kind: K; data: T }
  | Cate20DexClientFailure
  | { kind: 'error'; code: FfiErrorCode | 'invalid_native_response' };

const nativeJson = (value: string): unknown => {
  try { return JSON.parse(value); } catch { return undefined; }
};

async function readyDexIntent(chain: ChainNameEnum, txid: string): Promise<
  { kind: 'ready'; data: Cate20DexReadyIntent; raw: string } | Cate20DexClientFailure
> {
  try {
    const response = await cate20DexIntentReady(chain, txid);
    if (response.httpStatus !== 200)
      return { kind: 'error', code: 'request_rejected', errorKey: 'cate20-dex.request-rejected' };
    const intent = parseCate20Intent(response.body, txid);
    if (intent?.status !== 'accepted')
      return { kind: 'error', code: 'invalid_response', errorKey: 'cate20-dex.invalid-response' };
    return { kind: 'ready', data: intent, raw: JSON.stringify(response.body) };
  } catch {
    return { kind: 'error', code: 'dex_unavailable', errorKey: 'cate20-dex.unavailable' };
  }
}

export class TransactionService {
  config: WalletBackendConfig;
  syncCoordinator: SyncCoordinator;
  inSend: boolean = false;

  constructor(config: WalletBackendConfig, syncCoordinator: SyncCoordinator) {
    this.config = config;
    this.syncCoordinator = syncCoordinator;
  }

  setInSend(value: boolean): void {
    this.inSend = value;
  }

  getInSend(): boolean {
    return this.inSend;
  }

  // `sendAll` routes the propose phase through the native `sendAllProcess`
  // (zingolib's `propose_send_all`) instead of `sendProcess`. The amount the
  // Send screen shows as the maximum is sized by a send-max proposal, and an
  // ordinary send request for it can be refused by the input selector, so the
  // whole balance only goes out this way. The confirm phase is the same for
  // both: the proposal is already stored.
  async sendTransaction(
    sendJson: Array<SendJsonToTypeType>,
    sendAll: boolean = false,
  ): Promise<string> {
    const sendTxPromise = new Promise<string>(async (resolve, reject) => {
      await this.syncCoordinator.clearTimers();
      this.setInSend(true);
      this.config.keepAwake(true);

      let sendError: string = '';
      let sendTxids: string = '';
      /** A proposal is stored and `confirm`, which always consumes it, has not run. */
      let stored = false;
      try {
        await withSyncStopped(async () => {
          // sendProcess and confirmProcess reject on failure (typed FFI
          // errors); the catch owns that path. Only an empty resolution — a
          // programming error — is classified here.
          const proposeStr: string = sendAll
            ? await RPCModule.sendAllProcess(
                sendJson[0].address,
                sendJson[0].memo ?? '',
              )
            : await RPCModule.sendProcess(JSON.stringify(sendJson));
          stored = true;
          if (!proposeStr) {
            console.log('Internal Error propose');
            sendError = 'Error: Internal RPC Error: propose';
          }
          if (!sendError) {
            const proposeJSON: RPCSendProposeType =
              await JSON.parse(proposeStr);
            if (proposeJSON.error) {
              console.log(`Error propose ${proposeJSON.error}`);
              sendError = proposeJSON.error;
            }
            if (!sendError) {
              stored = false;
              const sendStr: string = await RPCModule.confirmProcess();
              if (!sendStr) {
                console.log('Internal Error confirm');
                sendError = 'Error: Internal RPC Error: confirm';
              }
              if (!sendError) {
                const sendJSON: RPCSendType = await JSON.parse(sendStr);
                if (sendJSON.error) {
                  console.log(`Error confirm ${sendJSON.error}`);
                  sendError = sendJSON.error;
                } else if (sendJSON.txids && sendJSON.txids.length > 0) {
                  sendTxids = sendJSON.txids.join(', ');
                }
              }
            }
          }
        });
      } catch (error) {
        console.log(`Critical Error send ${error}`);
        sendError = `Error: send ${error}`;
      }
      // Left stored, the proposal would hold continuous sync paused (#3104).
      if (stored) {
        await RPCModule.declineProcess().catch(error =>
          console.log(`Error decline ${error}`),
        );
      }

      await this.syncCoordinator.configure();
      this.setInSend(false);

      if (sendTxids) {
        resolve(sendTxids);
        return;
      }
      if (sendError) {
        reject(sendError);
        return;
      }
    });

    return sendTxPromise;
  }

  // Pays a swap deposit, answering every txid in order, the vault payment
  // last. A memo rides in an OP_RETURN, which a shielded spend cannot carry:
  // a memo-bearing deposit is a deshield to a wallet-owned transparent
  // address and that address paying the vault, through its own native entry
  // point. The same pair, carrying no memo, serves a provider that checks the
  // deposit came from the declared source address. Otherwise it is one
  // ordinary send, with Maya's shielded memo as a 0 ZEC note beside it.
  async sendSwapDeposit(args: SwapDepositArgs): Promise<string[]> {
    const carriesMemo = !!args.memoBytes && args.memoBytes.length > 0;
    if (!depositSpendsSourceAddress(args)) {
      const sendJson: Array<SendJsonToTypeType> = [
        { address: args.depositAddress, amount: args.amountAtomic },
      ];
      if (args.shieldedMemoAddress && args.memoBytes && carriesMemo) {
        sendJson.push({
          address: args.shieldedMemoAddress,
          amount: 0,
          memo: utf8Text(args.memoBytes),
        });
      }
      const joined = await this.sendTransaction(sendJson);
      return joined
        .split(',')
        .map(s => s.trim())
        .filter(s => s.length > 0);
    }

    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      const answer = await withSyncStopped(() =>
        RPCModule.sendSwapDepositProcess(
          args.depositAddress,
          String(args.amountAtomic),
          args.memoBytes && carriesMemo ? bytesToHex(args.memoBytes) : '',
        ),
      ).catch(rejection => {
        throw asDepositAfterDeshield(rejection);
      });
      const parsed: RPCSendType = JSON.parse(answer);
      if (parsed.error) {
        throw new Error(parsed.error);
      }
      return parsed.txids ?? [];
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }

  async sendCate20Transfer(args: Cate20SendArgs): Promise<string> {
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      return await withSyncStopped(async () => {
        const receipt = await RPCModule.sendCate20Transfer(
          args.source, args.ticker, args.amount, args.nonce, args.recipient,
        );
        await doSave(); // Keep the spent input recorded if the app closes immediately.
        return receipt;
      });
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }

  async sendCate20Deploy(args: Cate20DeployArgs): Promise<string> {
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      return await withSyncStopped(async () => {
        const receipt = await RPCModule.sendCate20Deploy(args.source, args.ticker);
        await doSave(); // Persist the spent input before reporting submission.
        return receipt;
      });
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }

  async createCate20DexIntent(args: Cate20DexIntentArgs): Promise<Cate20DexIntentCreationResult> {
    if (!Number.isSafeInteger(args.expiryHeight) || args.expiryHeight <= 0 ||
        args.expiryHeight > 0xffffffff)
      return { kind: 'error', code: 'invalid_intent_terms' };
    const anchor = args.anchorCatemoto;
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      return await withSyncStopped(async () => {
        const nonce = await cate20DexNextNonce(args.chain, args.source);
        let rawHex: string;
        try {
          rawHex = await RPCModule.cate20DexBuildIntent(
            args.source, args.ticker, args.amount, nonce,
            args.priceCatemoto, args.expiryHeight, anchor,
          );
        } catch (rejection) {
          return { kind: 'error', code: toFfiError(rejection).code };
        }
        return cate20DexSubmitIntent(args.chain, args.source, {
          ticker: args.ticker, amount: args.amount, nonce,
          priceCatemoto: args.priceCatemoto,
          expiryHeight: String(args.expiryHeight),
        }, anchor, rawHex);
      });
    } catch (rejection) {
      if (typeof rejection === 'object' && rejection !== null &&
          'code' in rejection && rejection.code === 'relay_stale')
        return { kind: 'error', code: 'relay_stale' };
      return { kind: 'error', code: toFfiError(rejection).code };
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }

  async signCate20DexOffer(args: Cate20DexTradeArgs): Promise<
    Cate20DexTradeResult<'publishedOffer', Cate20DexOpenSignedOfferRow>
  > {
    const ready = await readyDexIntent(args.chain, args.id);
    if (ready.kind === 'error') return ready;
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      return await withSyncStopped(async () => {
        let signedJson: string;
        try {
          signedJson = await RPCModule.cate20DexSignOffer(args.source, ready.raw);
        } catch (rejection) {
          return { kind: 'error' as const, code: toFfiError(rejection).code };
        }
        const offer = parseCate20DexSignedOffer(nativeJson(signedJson), ready.data);
        if (!offer) return { kind: 'error' as const, code: 'invalid_native_response' as const };
        return cate20DexPublishedOffer(args.chain, offer);
      });
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }

  async completeCate20DexFill(args: Cate20DexTradeArgs): Promise<
    Cate20DexTradeResult<'fillBroadcast', Cate20DexFillSubmission>
  > {
    const listing = await cate20DexFullSignedOffer(args.chain, args.id);
    if (listing.kind === 'error') return listing;
    const ready = await readyDexIntent(args.chain, listing.data.intent.txid);
    if (ready.kind === 'error') return ready;
    let customFee: string | undefined;
    try {
      customFee = (await SettingsFileImpl.readSettings()).dexTradeFeeCatemoto;
    } catch {
      return { kind: 'error', code: 'InvalidInput' };
    }
    if (customFee && (!/^[1-9][0-9]*$/.test(customFee) ||
      BigInt(customFee) > 2n ** 64n - 1n))
      return { kind: 'error', code: 'InvalidInput' };
    if (customFee && typeof RPCModule.cate20DexCompleteFillWithFee !== 'function')
      return { kind: 'error', code: 'InvalidInput' };
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      return await withSyncStopped(async () => {
        let fillJson: string;
        try {
          fillJson = customFee
            ? await RPCModule.cate20DexCompleteFillWithFee(
              args.source, ready.raw, JSON.stringify(listing.data.offer), customFee,
            )
            : await RPCModule.cate20DexCompleteFill(
              args.source, ready.raw, JSON.stringify(listing.data.offer),
            );
        } catch (rejection) {
          return { kind: 'error' as const, code: toFfiError(rejection).code };
        }
        const fill = parseCate20DexCompletedFill(nativeJson(fillJson));
        if (!fill) return { kind: 'error' as const, code: 'invalid_native_response' as const };
        return cate20DexBroadcastFill(args.chain, args.id, fill.buyer, fill.rawHex);
      });
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }

  // Transmits the stored OP_RETURN step of a deposit whose deshield already
  // went out, which zingolib keeps until this is called. Answers the vault
  // payment's txid alone.
  async resumeSwapDeposit(): Promise<string[]> {
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      const parsed: RPCSendType = JSON.parse(
        await withSyncStopped(() => RPCModule.confirmProcess()).catch(
          rejection => {
            throw asDepositAfterDeshield(rejection);
          },
        ),
      );
      if (parsed.error) {
        throw new Error(parsed.error);
      }
      holdDeshield(undefined);
      return parsed.txids ?? [];
    } finally {
      await this.syncCoordinator.configure();
      this.setInSend(false);
    }
  }
}

/**
 * A deposit rejection as zingolib's held-deposit case when the FFI code says
 * so, remembering which deshield it holds; any other rejection as it came.
 */
function asDepositAfterDeshield(rejection: unknown): unknown {
  const error = toFfiError(rejection);
  if (error.code !== 'SendAfterDeshield') {
    return rejection;
  }
  const typed = depositAfterDeshieldError(error.message);
  holdDeshield(typed.deshieldTxId);
  return typed;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** Hermes has TextEncoder but no TextDecoder. */
function utf8Text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('utf8');
}
