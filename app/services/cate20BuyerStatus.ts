import { ChainNameEnum } from '@app/AppState';
import { cate20DexNetwork } from './cate20';
import { cate20Intent, endpoint, type Cate20Intent } from './cate20';
import {
  cate20DexOfferDetails, cate20DexTradeStatusRequest, cate20DexValidatedTradeStatus,
  type Cate20DexSignedIntentOffer,
} from './cate20Dex';
import { sellerOfferHash } from './cate20SellerStore';
import type { BuyerFill } from './cate20BuyerStore';

export type BuyerStatus =
  | { kind: 'broadcast' | 'pending_relay' | 'complete'; confirmations: number }
  | { kind: 'failed'; code: 'spent' | 'relay_inert' | 'expired' }
  | { kind: 'error'; code: 'relay_stale' | 'invalid_response' | 'dex_unavailable' | 'wrong_network' };

const invalid = { kind: 'error', code: 'invalid_response' } as const;
const stale = { kind: 'error', code: 'relay_stale' } as const;
const unavailable = { kind: 'error', code: 'dex_unavailable' } as const;
const broadcast = { kind: 'broadcast', confirmations: 0 } as const;
const spent = { kind: 'failed', code: 'spent' } as const;
const object = (input: unknown): input is Record<string, unknown> => !!input && typeof input === 'object';

function matches(fill: BuyerFill, intent: Cate20Intent) {
  return intent.txid === fill.id && intent.id === `${fill.id}:1` && intent.anchorVout === 1 &&
    intent.seller === fill.seller && intent.ticker === fill.ticker && intent.amount === fill.amount &&
    intent.priceCatemoto === fill.priceCatemoto && intent.nonce === fill.nonce && intent.expiryHeight === fill.expiryHeight;
}

function matchesPayment(tx: Record<string, unknown>, fill: BuyerFill, offer: Cate20DexSignedIntentOffer) {
  if (!Array.isArray(tx.vin) || tx.vin.length !== 3 || !Array.isArray(tx.vout) ||
      (tx.vout.length !== 2 && tx.vout.length !== 3)) return false;
  const anchor: unknown = tx.vin[0];
  const payout: unknown = tx.vout[0];
  const record: unknown = tx.vout[1];
  return object(anchor) && anchor.txid === fill.id && anchor.vout === 1 &&
    object(payout) && payout.n === 0 && payout.valueZat === offer.payout_zat && object(payout.scriptPubKey) &&
    payout.scriptPubKey.hex === `76a914${fill.seller}88ac` &&
    object(record) && record.n === 1 && record.valueZat === 0 && object(record.scriptPubKey) &&
    record.scriptPubKey.hex === `6a2b43415453020201${fill.id}00000001`;
}

export async function checkBuyerStatus(
  chain: ChainNameEnum, fill: BuyerFill, walletTip: number, signal?: AbortSignal,
): Promise<BuyerStatus> {
  if (!cate20DexNetwork(chain)) return { kind: 'error', code: 'wrong_network' };
  const response = await cate20DexTradeStatusRequest(chain, fill.id, signal).catch(() => undefined);
  if (!response || response.httpStatus !== 200) return unavailable;
  const trade = cate20DexValidatedTradeStatus(response, fill.id);
  if (!trade) return invalid;
  const [detail, lookup, explorer] = await Promise.all([
    cate20DexOfferDetails(chain, fill.id, signal),
    cate20Intent(chain, fill.id, signal),
    fetch(`${endpoint(chain).explorer}/api/tx/${fill.txid}`, { signal }).catch(() => undefined),
  ]);
  if (detail.kind === 'error') return detail.code === 'invalid_response' ? invalid : unavailable;
  const row = detail.data;
  if (row.status === 'awaiting_signature' || !row.offer || !matches(fill, row.intent) ||
      (fill.offerHash && sellerOfferHash(row.offer) !== fill.offerHash)) return invalid;
  if (row.status !== trade.status || (row.confirmations ?? 0) !== trade.confirmations ||
      row.txid !== (trade.txid ?? undefined) || row.relayTip.hash !== trade.relayTip.hash ||
      row.relayTip.height !== trade.relayTip.height) return stale;
  if (lookup.kind === 'error') {
    if (lookup.code === 'relay_unavailable') return unavailable;
    return lookup.code === 'invalid_intent_response' ? invalid : stale;
  }
  const intent = lookup.intent;
  if (!matches(fill, intent)) return invalid;
  if (intent.tip !== intent.scannedHeight || intent.tip < walletTip || intent.acceptedHeight < 1 ||
      row.intent.acceptedHeight !== intent.acceptedHeight || row.intent.intentActivationHeight !== intent.intentActivationHeight ||
      row.intent.scannedHeight > intent.tip || row.relayTip.height > intent.tip ||
      (row.intent.scannedHeight === intent.tip && row.intent.scannedHash !== intent.scannedHash) ||
      (row.relayTip.height === intent.tip && row.relayTip.hash !== intent.scannedHash)) return stale;
  if (intent.status === 'filled' && (intent.fillTxid !== fill.txid || intent.buyer !== fill.buyer)) return spent;
  if (row.txid && (row.txid !== fill.txid || row.buyer !== fill.buyer)) return invalid;
  if (row.status === 'stale') return stale;
  if (row.status === 'spent') return intent.status === 'filled' ? stale : spent;
  if (!explorer || (!explorer.ok && explorer.status !== 404)) return unavailable;
  const tx: unknown = explorer.ok ? await explorer.json().catch(() => undefined) : undefined;
  if (explorer.ok && (!object(tx) || tx.txid !== fill.txid)) return invalid;
  if (!object(tx) || tx.confirmations === 0 || (tx.confirmations === undefined && tx.blockhash === undefined)) {
    if (intent.status === 'filled' || trade.confirmations > 0) return stale;
    if (intent.tip >= fill.expiryHeight) return { kind: 'failed', code: 'expired' };
    return broadcast;
  }
  const confirmations = tx.confirmations;
  if (typeof confirmations !== 'number' || !Number.isSafeInteger(confirmations) || confirmations < 1 ||
      typeof tx.blockhash !== 'string' || !/^[0-9a-f]{64}$/.test(tx.blockhash) ||
      !matchesPayment(tx, fill, row.offer)) return invalid;
  if (trade.confirmations > 0 && trade.confirmations !== confirmations) return stale;
  if (intent.status !== 'filled') {
    if (row.status === 'complete') return stale;
    if (row.status === 'relay_inert') return { kind: 'failed', code: 'relay_inert' };
    return { kind: 'pending_relay', confirmations };
  }
  if (intent.tip - intent.filledHeight + 1 !== confirmations ||
      (confirmations === 1 && tx.blockhash !== intent.scannedHash)) return stale;
  const recovered = fill.uncertain && !row.txid && (row.status === 'submitting' || row.status === 'open');
  if (row.status !== 'complete' && !recovered) return { kind: 'pending_relay', confirmations };
  if (confirmations > 1) {
    const block = await fetch(`${endpoint(chain).explorer}/api/block/${intent.tip}`, { signal }).catch(() => undefined);
    if (!block?.ok) return unavailable;
    const head: unknown = await block.json().catch(() => undefined);
    if (!object(head) || head.height !== intent.tip || head.hash !== intent.scannedHash) return stale;
  }
  return { kind: 'complete', confirmations };
}
