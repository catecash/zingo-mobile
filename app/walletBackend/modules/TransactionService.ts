/**
 * Handles the two-phase send flow: propose → confirm.
 *
 * sendTransaction clears the sync timer and runs propose and confirm with the
 * sync engine stopped (withSyncStopped), then restarts the timer via
 * SyncCoordinator.configure; the next tick launches the engine again. Swap
 * deposits run the same way. The inSend flag is exposed so the UI can gate
 * actions that must not run during a send.
 */
import { Platform } from 'react-native';
import { ChainNameEnum, SendJsonToTypeType } from '@app/AppState';
import RPCModule from '@app/RPCModule';
import { parseCate20DexPreviewResult, validIntentAnchor, validIntentNonce,
  validIntentTerms } from '@app/walletBackend/types/Cate20DexIntentPreview';
import type { Cate20DexIntentPreview, Cate20DexIntentPreviewOutcome } from '@app/walletBackend/types/Cate20DexIntentPreview';
export type { Cate20DexIntentPreview } from '@app/walletBackend/types/Cate20DexIntentPreview';
import { cate20DexBroadcastFill, cate20DexVerifiedPurchase, cate20DexIntentReady,
  cate20DexNonceAccount, cate20DexListedIntent, cate20DexPublishedOffer, cate20DexSubmitIntent,
  parseCate20DexCompletedFill, parseCate20DexSignedOffer } from '@app/services/cate20Dex';
import type { Cate20DexClientFailure, Cate20DexCoin, Cate20DexFillSubmission,
  Cate20DexIntentSubmissionResult, Cate20DexOpenSignedOfferRow,
  Cate20DexReadyIntent } from '@app/services/cate20Dex';
import { cate20Accounts, cate20DexNetwork, parseCate20Intent } from '@app/services/cate20';
import { clearSellerIntent, loadSellerIntent, reserveSellerIntent, saveSellerIntent, matchesSellerIntent,
  sellerHash, sellerOfferHash, sellerOfferMatches, replaceSellerIntent, withSellerListing } from '@app/services/cate20SellerStore';
import { loadBuyerFill, reserveBuyerFill, saveBuyerFill, clearBuyerFill } from '@app/services/cate20BuyerStore';
import type { SellerIntent } from '@app/services/cate20SellerStore';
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
  reviewTip?: number;
  tokenDecimals?: number;
};
export type Cate20DexIntentPreviewResult = Cate20DexIntentPreviewOutcome |
  { kind: 'error'; code: 'signing_failed' | 'wrong_network' | 'invalid_seller' |
    'intent_expired' | 'insufficient_token_balance' | 'token_unavailable' | 'decimals_changed' |
    'relay_stale' | 'dex_unavailable' | 'invalid_response' |
    'intent_transaction_mismatch' | 'read_only' };

function matchesIntent(args: Cate20DexIntentArgs, preview: Cate20DexIntentPreview): boolean {
  return args.source === preview.seller && args.ticker === preview.ticker &&
    args.amount === preview.amount && args.priceCatemoto === preview.priceCatemoto &&
    args.expiryHeight === preview.expiryHeight && args.anchorCatemoto === preview.anchorCatemoto;
}

export type Cate20DexIntentCreationResult = Cate20DexIntentSubmissionResult |
  { kind: 'refresh'; reason: 'transaction_expired' } |
  { kind: 'error'; code: FfiErrorCode };
export type Cate20DexTradeArgs = { chain: ChainNameEnum; source: string; id: string };
export type Cate20DexTradeResult<K extends string, T> =
  | { kind: K; data: T }
  | Cate20DexClientFailure
  | { kind: 'error'; code: FfiErrorCode | 'invalid_native_response' |
      (K extends 'publishedOffer' ? 'publication_unknown' :
        K extends 'fillBroadcast' ? 'broadcast_unknown' | 'active_fill' | 'fill_changed' :
          K extends 'fillPreview' | 'prepared' ? 'active_fill' : never) };

export type Cate20DexFillPreview = Readonly<{
  id: string;
  source: string;
  buyer: string;
  seller: string;
  ticker: string;
  amount: string;
  priceCatemoto: string;
  nonce: string;
  expiryHeight: number;
  feeCatemoto: string;
  requiredCatemoto: string;
  changeCatemoto: string;
  fundingTxid: string;
  fundingVout: number;
  fundingCatemoto: string;
  rawHex: string;
  txid: string;
}>;

type PreparedFill = {
  preview: Cate20DexFillPreview;
  walletId: string;
  offerHash: string;
  coin: Cate20DexCoin;
  customFee?: string;
  tip: number;
  tipHash: string;
};
type PreparedPurchase = Cate20DexTradeResult<'prepared', PreparedFill>;

type Publication = Cate20DexTradeResult<'publishedOffer', Cate20DexOpenSignedOfferRow>;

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
    const intent = parseCate20Intent(response.body, txid, cate20DexNetwork(chain) ?? 'devnet');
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

  private readonly previews = new WeakMap<Cate20DexIntentPreview, { walletId: string; decimals: number }>();

  async previewCate20DexIntent(request: Cate20DexIntentArgs): Promise<Cate20DexIntentPreviewResult> {
    const args = { ...request };
    const { chain, source, ticker, amount, priceCatemoto, expiryHeight, anchorCatemoto } = args;
    if (!cate20DexNetwork(chain) || (chain === ChainNameEnum.catecashTestnetChainName && Platform?.OS !== 'ios') ||
        chain !== this.config.server.chainName)
      return { kind: 'error', code: 'wrong_network' };
    if (this.config.readOnly) return { kind: 'error', code: 'read_only' };
    if (typeof source !== 'string' || !/^\S+$/.test(source) ||
        !validIntentAnchor(anchorCatemoto) || !validIntentTerms(args))
      return { kind: 'error', code: 'invalid_terms' };

    const wallet = this.config.sellerWallet?.(source);
    if (!wallet) return { kind: 'error', code: 'invalid_seller' };
    let account;
    try {
      account = await cate20DexNonceAccount(chain, source);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'relay_stale')
        return { kind: 'error', code: 'relay_stale' };
      return { kind: 'error', code: 'dex_unavailable' };
    }
    const active = this.config.sellerWallet?.(source);
    if (this.config.readOnly || active?.id !== wallet.id || account.address !== source ||
        chain !== this.config.server.chainName) return { kind: 'error', code: 'invalid_seller' };
    const tip = Math.max(active.tip, wallet.tip, args.reviewTip ?? 0, account.tip);
    if (expiryHeight <= tip) return { kind: 'error', code: 'intent_expired' };
    if (account.scannedHeight !== tip || account.tip !== tip) return { kind: 'error', code: 'relay_stale' };
    const token = account.tokens.find(entry => entry.ticker === ticker);
    if (!token || BigInt(token.amount) === 0n) return { kind: 'error', code: 'token_unavailable' };
    if (args.tokenDecimals !== undefined && token.decimals !== args.tokenDecimals)
      return { kind: 'error', code: 'decimals_changed' };
    if (BigInt(token.amount) < BigInt(amount)) return { kind: 'error', code: 'insufficient_token_balance' };
    const nonce = account.nextNonce;
    if (!validIntentNonce(nonce)) return { kind: 'error', code: 'invalid_response' };

    let json: string;
    try {
      json = await RPCModule.cate20DexPreviewIntent(
        source, ticker, amount, nonce, priceCatemoto, expiryHeight, anchorCatemoto,
      );
    } catch (error) {
      const { code } = toFfiError(error);
      switch (code) {
        case 'DexInvalidTerms':
        case 'DexIntentExpired': return { kind: 'error', code: 'invalid_terms' };
        case 'DexStaleChain':
        case 'DexSpentInput': return { kind: 'error', code: 'stale_wallet_data' };
        case 'DexInsufficientFunds': return { kind: 'error', code: 'insufficient_funds' };
        default: return { kind: 'error', code: 'signing_failed' };
      }
    }
    const result = parseCate20DexPreviewResult(nativeJson(json));
    if (result.kind === 'error') return result;
    if (result.preview.nonce !== nonce || !matchesIntent(args, result.preview))
      return { kind: 'error', code: 'intent_transaction_mismatch' };
    if (this.config.sellerWallet?.(source)?.id !== wallet.id)
      return { kind: 'error', code: 'invalid_seller' };
    this.previews.set(Object.freeze(result.preview), { walletId: wallet.id, decimals: token.decimals });
    return result;
  }

  async createCate20DexIntent(
    request: Cate20DexIntentArgs, reviewed: Cate20DexIntentPreview,
  ): Promise<Cate20DexIntentCreationResult> {
    const context = this.previews.get(reviewed);
    const walletId = context?.walletId;
    this.previews.delete(reviewed);
    if (!walletId || !matchesIntent(request, reviewed))
      return { kind: 'error', code: 'intent_transaction_mismatch' };
    const { chain } = request;
    const { seller, ticker, amount, nonce, priceCatemoto, expiryHeight, anchorCatemoto, rawHex } = reviewed;
    if (!cate20DexNetwork(chain) || (chain === ChainNameEnum.catecashTestnetChainName && Platform?.OS !== 'ios') ||
        chain !== this.config.server.chainName)
      return { kind: 'error', code: 'wrong_network' };
    if (this.config.readOnly || this.config.sellerWallet?.(seller)?.id !== walletId)
      return { kind: 'error', code: 'invalid_seller' };

    const accounts = await cate20Accounts(chain, [seller]).catch(() => undefined);
    const account = accounts?.find(entry => entry.address === seller);
    if (!account) return { kind: 'error', code: 'dex_unavailable' };
    const current = this.config.sellerWallet?.(seller);
    if (this.config.readOnly || current?.id !== walletId || chain !== this.config.server.chainName)
      return { kind: 'error', code: 'invalid_seller' };
    if (account.scannedHeight !== account.tip || account.tip < current.tip)
      return { kind: 'error', code: 'relay_stale' };
    if (expiryHeight <= account.tip) return { kind: 'error', code: 'intent_expired' };
    if (account.nextNonce !== nonce) return { kind: 'error', code: 'stale_nonce' };
    const token = account.tokens.find(entry => entry.ticker === ticker);
    if (!token || token.decimals !== context.decimals || BigInt(token.amount) < BigInt(amount))
      return { kind: 'error', code: 'insufficient_token_balance' };

    const status = await RPCModule.cate20DexValidateIntent(JSON.stringify(reviewed), account.tip)
      .catch(() => undefined);
    const active = this.config.sellerWallet?.(seller);
    if (this.config.readOnly || active?.id !== walletId || chain !== this.config.server.chainName)
      return { kind: 'error', code: 'invalid_seller' };
    if (active.tip >= expiryHeight) return { kind: 'error', code: 'intent_expired' };
    if (active.tip > account.tip) return { kind: 'error', code: 'relay_stale' };
    switch (status) {
      case 'valid': break;
      case 'fee_changed': return { kind: 'error', code: 'intent_fee_invalid' };
      case 'input_unavailable': return { kind: 'error', code: 'seller_funding_invalid' };
      case 'transaction_expired': return { kind: 'refresh', reason: status };
      case 'intent_expired': return { kind: 'error', code: 'intent_expired' };
      case 'invalid_terms': return { kind: 'error', code: 'DexInvalidTerms' };
      case 'stale_wallet_data': return { kind: 'error', code: 'DexStaleChain' };
      default: return { kind: 'error', code: 'invalid_response' };
    }
    const txid = await RPCModule.cate20DexIntentTxid(rawHex).catch(() => undefined);
    if (typeof txid !== 'string' || !/^[0-9a-f]{64}$/.test(txid))
      return { kind: 'error', code: 'invalid_response' };
    const intent = { seller, ticker, amount, nonce, priceCatemoto, expiryHeight, anchorCatemoto, txid,
      uncertain: true, tokenDecimals: context.decimals };
    try {
      if (!await reserveSellerIntent(chain, walletId, intent))
        return { kind: 'error', code: 'active_intent' };
    } catch {
      return { kind: 'error', code: 'dex_unavailable' };
    }
    try {
      const owner = this.config.sellerWallet?.(seller);
      if (this.config.readOnly || owner?.id !== walletId || chain !== this.config.server.chainName) {
        await clearSellerIntent(chain, walletId, intent);
        return { kind: 'error', code: 'invalid_seller' };
      }
      if (owner.tip > account.tip) {
        await clearSellerIntent(chain, walletId, intent);
        return { kind: 'error', code: owner.tip >= expiryHeight ? 'intent_expired' : 'relay_stale' };
      }
      const receipt = await cate20DexSubmitIntent(chain, seller, {
        ticker, amount, nonce, priceCatemoto, expiryHeight: String(expiryHeight),
      }, anchorCatemoto, rawHex);
      if (receipt.kind === 'submitted') {
        if (receipt.txid !== txid) return { kind: 'error', code: 'broadcast_unknown' };
        await saveSellerIntent(chain, walletId, { ...intent, uncertain: false });
      } else if (receipt.code !== 'broadcast_unknown') {
        await clearSellerIntent(chain, walletId, intent);
      }
      return receipt;
    } catch {
      return { kind: 'error', code: 'broadcast_unknown' };
    }
  }

  async signCate20DexOffer({ chain, source, id }: Cate20DexTradeArgs): Promise<Publication> {
    const seller = () => !this.config.readOnly && !!cate20DexNetwork(chain) &&
      (chain !== ChainNameEnum.catecashTestnetChainName || Platform?.OS === 'ios') &&
      chain === this.config.server.chainName ? this.config.sellerWallet?.(source) : undefined;
    const walletId = seller()?.id;
    if (!walletId) return { kind: 'error', code: 'DexInvalidTerms' };
    const invalid = { kind: 'error', code: 'DexInvalidTerms' } as const;
    const uncertain = { kind: 'error', code: 'publication_unknown' } as const;
    const stale = { kind: 'error', code: 'DexStaleChain' } as const;
    const failed = { kind: 'error', code: 'invalid_native_response' } as const;
    const publication = await withSellerListing<Publication>(chain, walletId, async () => {
      const sale = await loadSellerIntent(chain, walletId).catch(() => undefined);
      if (seller()?.id !== walletId || !sale || sale.seller !== source || sale.txid !== id || sale.listed)
        return invalid;
      if (sale.publicationPending) return uncertain;
      const ready = await readyDexIntent(chain, id);
      if (ready.kind === 'error') return ready;
      const validWallet = () => {
        const active = seller();
        if (active?.id !== walletId) return invalid;
        if (active.tip >= sale.expiryHeight) return { kind: 'error', code: 'DexIntentExpired' } as const;
        if (active.tip !== ready.data.tip || ready.data.scannedHeight !== active.tip) return stale;
      };
      if (!matchesSellerIntent(sale, ready.data)) return invalid;
      const initial = validWallet();
      if (initial) return initial;
      const listing = await cate20DexListedIntent(chain, id);
      if (listing.kind === 'error') return listing;
      const row = listing.data;
      if (row.id !== id || !matchesSellerIntent(sale, row.intent)) return invalid;
      const afterListing = validWallet();
      if (afterListing) return afterListing;
      if (row.status === 'open' && row.offer && sellerOfferMatches(sale, row)) {
        try {
          await replaceSellerIntent(chain, walletId, sale, { ...sale, listed: true, uncertain: false,
            offerId: id, offerHash: sellerOfferHash(row.offer) });
        } catch { return uncertain; }
        return { kind: 'publishedOffer', data: { ...row, status: 'open', offer: row.offer } };
      }
      if (row.status !== 'awaiting_signature') return invalid;
      await this.syncCoordinator.clearTimers();
      this.setInSend(true);
      this.config.keepAwake(true);
      try {
        return await withSyncStopped(async (): Promise<Publication> => {
          const current = await loadSellerIntent(chain, walletId).catch(() => undefined);
          if (!current || current.listed || current.publicationPending || current.seller !== source ||
              current.anchorCatemoto !== sale.anchorCatemoto || !matchesSellerIntent(current, ready.data)) return invalid;
          const beforeSign = validWallet();
          if (beforeSign) return beforeSign;
          let signedJson: string;
          try {
            signedJson = await RPCModule.cate20DexSignOffer(source, JSON.stringify({
              ...ready.data, reviewedAnchorCatemoto: sale.anchorCatemoto,
            }));
          } catch (rejection) {
            return { kind: 'error', code: toFfiError(rejection).code };
          }
          const offer = parseCate20DexSignedOffer(nativeJson(signedJson), ready.data);
          if (!offer || String(offer.seller[0].value_zat) !== sale.anchorCatemoto) return failed;
          const afterSign = validWallet();
          if (afterSign) return afterSign;
          const fresh = await readyDexIntent(chain, id);
          if (fresh.kind === 'error') return fresh;
          if (!matchesSellerIntent(sale, fresh.data)) return invalid;
          if (fresh.data.scannedHash !== ready.data.scannedHash || fresh.data.tip !== ready.data.tip ||
              fresh.data.scannedHeight !== ready.data.scannedHeight ||
              fresh.data.acceptedHeight !== ready.data.acceptedHeight ||
              fresh.data.intentActivationHeight !== ready.data.intentActivationHeight) return stale;
          const pending: SellerIntent = { ...sale, offerId: id, offerHash: sellerOfferHash(offer), publicationPending: true };
          try {
            await replaceSellerIntent(chain, walletId, sale, pending);
          } catch { return failed; }
          try {
            const beforePost = validWallet();
            if (beforePost) {
              await replaceSellerIntent(chain, walletId, pending, sale);
              return beforePost;
            }
            const posted = await cate20DexPublishedOffer(chain, offer);
            if (posted.kind === 'error') {
              if (posted.code !== 'relay_stale' && posted.code !== 'intent_not_ready') return uncertain;
              await replaceSellerIntent(chain, walletId, pending, sale);
              return posted;
            }
            if (posted.data.status !== 'open' || !sellerOfferMatches(pending, posted.data)) return uncertain;
            await replaceSellerIntent(chain, walletId, pending,
              { ...pending, uncertain: false, listed: true, publicationPending: undefined });
            return posted;
          } catch { return uncertain; }
        });
      } finally {
        await this.syncCoordinator.configure();
        this.setInSend(false);
      }
    });
    return publication ?? invalid;
  }

  private readonly fills = new WeakMap<Cate20DexFillPreview, PreparedFill>();

  private buyerWallet(chain: ChainNameEnum, source: string) {
    if (this.config.readOnly || !cate20DexNetwork(chain) ||
        (chain === ChainNameEnum.catecashTestnetChainName && Platform?.OS !== 'ios') ||
        chain !== this.config.server.chainName) return undefined;
    return (this.config.buyerWallet ?? this.config.sellerWallet)?.(source);
  }

  private async prepareFill({ chain, source, id }: Cate20DexTradeArgs, previous?: PreparedFill): Promise<PreparedPurchase> {
    const wallet = this.buyerWallet(chain, source);
    const buyer = sellerHash(source);
    const invalid = { kind: 'error', code: 'DexInvalidTerms' } as const;
    if (!wallet?.id || !buyer || (previous && previous.walletId !== wallet.id)) return invalid;
    try {
      if (await loadBuyerFill(chain, wallet.id)) return { kind: 'error', code: 'active_fill' };
    } catch { return { kind: 'error', code: 'Read' }; }
    const stale = { kind: 'error', code: 'DexStaleChain' } as const;
    try {
      const [sync, height] = await Promise.all([
        RPCModule.syncCaughtUpInfo(), RPCModule.getLatestBlockWalletInfo(),
      ]);
      if (!wallet.tip || JSON.parse(sync)?.caught_up !== true || JSON.parse(height)?.height !== wallet.tip)
        return stale;
    } catch { return stale; }
    const verified = await cate20DexVerifiedPurchase(chain, id, buyer, wallet.tip);
    if (verified.kind === 'error') return verified;
    const { intent, offer } = verified.data;
    const offerHash = sellerOfferHash(offer);
    if (previous && (previous.offerHash !== offerHash || previous.tip > wallet.tip ||
        (previous.tip === wallet.tip && previous.tipHash !== intent.scannedHash))) return invalid;
    let customFee: string | undefined;
    try {
      const saved = (await SettingsFileImpl.readSettings()).dexTradeFeeCatemoto;
      if (saved !== undefined && typeof saved !== 'string') return { kind: 'error', code: 'InvalidInput' };
      customFee = saved || undefined;
    } catch { return { kind: 'error', code: 'InvalidInput' }; }
    if (customFee && (!/^[1-9][0-9]{0,19}$/.test(customFee) || BigInt(customFee) >= 2n ** 64n ||
        typeof RPCModule.cate20DexCompleteFillWithFee !== 'function'))
      return { kind: 'error', code: 'InvalidInput' };
    const stillCurrent = () => {
      const active = this.buyerWallet(chain, source);
      return active?.id === wallet.id && active.tip === intent.tip && active.tip < intent.expiryHeight;
    };
    if (!stillCurrent()) return invalid;
    await this.syncCoordinator.clearTimers();
    this.setInSend(true);
    this.config.keepAwake(true);
    try {
      return await withSyncStopped(async (): Promise<PreparedPurchase> => {
        if (!stillCurrent()) return invalid;
        const readyJson = JSON.stringify(intent);
        const offerJson = JSON.stringify(offer);
        let json: string;
        try {
          json = customFee
            ? await RPCModule.cate20DexCompleteFillWithFee(source, readyJson, offerJson, customFee)
            : await RPCModule.cate20DexCompleteFill(source, readyJson, offerJson);
        } catch (error) { return { kind: 'error', code: toFfiError(error).code }; }
        const { seller, ticker, amount, nonce, expiryHeight, priceCatemoto } = intent;
        const fill = parseCate20DexCompletedFill(nativeJson(json), buyer, priceCatemoto);
        if (!fill || (customFee && fill.feeCatemoto !== customFee) || fill.txid === id ||
            await RPCModule.cate20DexIntentTxid(fill.rawHex).catch(() => undefined) !== fill.txid)
          return { kind: 'error', code: 'invalid_native_response' };
        if (!stillCurrent()) return invalid;
        const { buyer: coin, rawHex, txid, feeCatemoto, requiredCatemoto, changeCatemoto } = fill;
        const preview = Object.freeze({ id, source, buyer, seller, ticker, amount, nonce, expiryHeight,
          priceCatemoto, rawHex, txid, feeCatemoto, requiredCatemoto, changeCatemoto,
          fundingTxid: Buffer.from(coin.txid).reverse().toString('hex'), fundingVout: coin.vout,
          fundingCatemoto: String(coin.value_zat) });
        return { kind: 'prepared', data: { preview, walletId: wallet.id, offerHash, coin, customFee,
          tip: intent.tip, tipHash: intent.scannedHash } };
      });
    } finally {
      this.setInSend(false);
      await this.syncCoordinator.configure();
    }
  }

  async previewCate20DexFill(args: Cate20DexTradeArgs): Promise<Cate20DexTradeResult<'fillPreview', Cate20DexFillPreview>> {
    const prepared = await this.prepareFill(args);
    if (prepared.kind === 'error') return prepared;
    const { preview, walletId } = prepared.data;
    if (this.buyerWallet(args.chain, preview.source)?.id !== walletId) return { kind: 'error', code: 'DexInvalidTerms' };
    this.fills.set(preview, prepared.data);
    return { kind: 'fillPreview', data: preview };
  }

  async completeCate20DexFill(
    args: Cate20DexTradeArgs, reviewed: Cate20DexFillPreview,
  ): Promise<Cate20DexTradeResult<'fillBroadcast', Cate20DexFillSubmission>> {
    const original = this.fills.get(reviewed);
    this.fills.delete(reviewed);
    const changed = { kind: 'error', code: 'fill_changed' } as const;
    const { chain, id, source } = args;
    if (!original || reviewed.source !== source || reviewed.id !== id ||
        this.buyerWallet(chain, source)?.id !== original.walletId) return changed;
    const fresh = await this.prepareFill({ chain, id, source }, original);
    if (fresh.kind === 'error') return fresh;
    const { walletId, offerHash, coin } = original;
    if (original.customFee !== fresh.data.customFee ||
        JSON.stringify(reviewed) !== JSON.stringify(fresh.data.preview)) return changed;
    const { buyer, seller, ticker, amount, priceCatemoto, nonce, expiryHeight, txid, feeCatemoto } = reviewed;
    const fill = { id, txid, buyer, seller, ticker, amount, priceCatemoto, nonce, expiryHeight,
      feeCatemoto, offerHash, uncertain: true };
    try {
      if (!await reserveBuyerFill(chain, walletId, fill)) return { kind: 'error', code: 'active_fill' };
    } catch { return { kind: 'error', code: 'Save' }; }
    const uncertain = { kind: 'error', code: 'broadcast_unknown' } as const;
    try {
      const settings = await SettingsFileImpl.readSettings().catch(() => undefined);
      const current = this.buyerWallet(chain, source);
      if (!settings || (settings.dexTradeFeeCatemoto === '' ? undefined : settings.dexTradeFeeCatemoto) !== original.customFee ||
          current?.id !== walletId || current.tip !== fresh.data.tip || current.tip >= expiryHeight) {
        await clearBuyerFill(chain, walletId, fill);
        return changed;
      }
      const receipt = await cate20DexBroadcastFill(chain, id, coin, reviewed.rawHex);
      if (receipt.kind === 'error') {
        if (receipt.code === 'dex_unavailable' || receipt.code === 'invalid_response') return uncertain;
        await clearBuyerFill(chain, walletId, fill);
        return receipt;
      }
      if (receipt.data.id !== id || receipt.data.txid !== txid) return uncertain;
      await saveBuyerFill(chain, walletId, { ...fill, uncertain: false });
      return receipt;
    } catch { return uncertain; }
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
