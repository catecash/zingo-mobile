import { ChainNameEnum } from '@app/AppState';
import { cate20Intent, endpoint, type Cate20Intent } from './cate20';
import {
  cate20DexOfferDetails, cate20DexReady, cate20DexTradeStatusRequest, cate20DexValidatedTradeStatus,
} from './cate20Dex';
import { matchesSellerTerms, sellerHash, sellerOfferMatches, type SellerIntent } from './cate20SellerStore';

export { matchesSellerIntent } from './cate20SellerStore';

type SellerFailure = 'relay_stale' | 'dex_unavailable' | 'invalid_response' | 'intent_transaction_mismatch' |
  'seller_funding_invalid' | 'wrong_network' | 'request_rejected';

export type SellerReadiness =
  | { kind: 'pending' }
  | { kind: 'pending_relay'; confirmations: number }
  | { kind: 'open'; confirmations: number; tip: number }
  | { kind: 'submitting' }
  | { kind: 'broadcast'; fillTxid: string }
  | { kind: 'failed'; code: 'spent' | 'relay_inert' | 'offer_not_found' }
  | { kind: 'expired' }
  | { kind: 'filled'; fillTxid: string }
  | { kind: 'ready'; confirmations: number; tip: number }
  | { kind: 'error'; code: SellerFailure };

const failure = (code: SellerFailure) => ({ kind: 'error', code } as const);
const object = (input: unknown): input is Record<string, unknown> => !!input && typeof input === 'object';
const hash = /^[0-9a-f]{64}$/;

function confirmedAnchor(tx: Record<string, unknown>, sale: SellerIntent, seller: string) {
  const anchor: unknown = Array.isArray(tx.vout) ? tx.vout[1] : undefined;
  return object(anchor) && anchor.n === 1 && Number.isSafeInteger(anchor.valueZat) &&
    String(anchor.valueZat) === sale.anchorCatemoto && object(anchor.scriptPubKey) &&
    anchor.scriptPubKey.hex === `76a914${seller}88ac`;
}

async function listedStatus(
  chain: ChainNameEnum, sale: SellerIntent, relay: Cate20Intent, walletTip: number, signal?: AbortSignal,
): Promise<SellerReadiness> {
  const id = sale.txid;
  if (sale.offerId && sale.offerId !== id) return failure('intent_transaction_mismatch');
  const response = await cate20DexTradeStatusRequest(chain, id, signal).catch(() => undefined);
  if (!response) return failure('dex_unavailable');
  if (response.httpStatus === 404 && object(response.body) && response.body.error === 'offer_not_found')
    return { kind: 'failed', code: 'offer_not_found' };
  const trade = cate20DexValidatedTradeStatus(response, id);
  if (!trade) return failure(response.httpStatus === 200 ? 'invalid_response' : 'dex_unavailable');

  const detail = await cate20DexOfferDetails(chain, id, signal);
  if (detail.kind === 'error') {
    if (detail.code === 'offer_not_found') return { kind: 'failed', code: 'offer_not_found' };
    return failure(detail.code === 'intent_not_ready' ? 'relay_stale' : detail.code);
  }
  const row = detail.data;
  if (row.status === 'awaiting_signature' || !sellerOfferMatches(sale, row))
    return failure('intent_transaction_mismatch');
  if (row.status !== trade.status || row.txid !== (trade.txid ?? undefined) ||
      (row.confirmations ?? 0) !== trade.confirmations ||
      row.relayTip.height !== trade.relayTip.height || row.relayTip.hash !== trade.relayTip.hash ||
      row.intent.acceptedHeight !== relay.acceptedHeight ||
      row.intent.intentActivationHeight !== relay.intentActivationHeight ||
      row.intent.scannedHeight !== row.intent.tip || row.intent.scannedHeight > relay.tip ||
      row.relayTip.height < relay.acceptedHeight || row.relayTip.height > relay.tip ||
      (row.relayTip.height === relay.tip && row.relayTip.hash !== relay.scannedHash) ||
      (row.intent.scannedHeight === relay.tip && row.intent.scannedHash !== relay.scannedHash))
    return failure('relay_stale');

  if (row.txid && (!row.buyer || row.buyer === row.seller || row.txid === id))
    return failure('invalid_response');
  switch (row.status) {
    case 'complete':
      if (relay.status !== 'filled') return failure('relay_stale');
      if (row.txid !== relay.fillTxid || row.buyer !== relay.buyer)
        return failure('intent_transaction_mismatch');
      if (trade.confirmations !== relay.tip - relay.filledHeight + 1) return failure('relay_stale');
      return { kind: 'filled', fillTxid: relay.fillTxid };
    case 'spent':
      return { kind: 'failed', code: 'spent' };
    case 'relay_inert':
      return relay.status === 'filled' ? failure('relay_stale') : { kind: 'failed', code: 'relay_inert' };
    case 'stale':
      return failure('relay_stale');
    case 'expired':
      return relay.status !== 'filled' && relay.tip >= sale.expiryHeight ? { kind: 'expired' } : failure('relay_stale');
    case 'pending_relay':
      return { kind: 'pending_relay', confirmations: trade.confirmations };
    case 'broadcast':
      return row.txid && trade.confirmations === 0 ? { kind: 'broadcast', fillTxid: row.txid } : failure('invalid_response');
    case 'submitting':
      return row.txid ? failure('invalid_response') : { kind: 'submitting' };
    case 'open':
      if (relay.status !== 'accepted' || relay.tip !== walletTip || relay.tip >= sale.expiryHeight ||
          row.txid || row.intent.scannedHeight !== relay.tip || row.intent.tip !== relay.tip)
        return failure('relay_stale');
      return { kind: 'open', confirmations: relay.confirmations, tip: relay.tip };
  }
}

export async function checkSellerReadiness(
  chain: ChainNameEnum, sale: SellerIntent, walletTip: number, signal?: AbortSignal,
): Promise<SellerReadiness> {
  if (chain !== ChainNameEnum.catecashDevnetChainName) return failure('wrong_network');
  const seller = sellerHash(sale.seller);
  if (!seller || !hash.test(sale.txid)) return failure('intent_transaction_mismatch');
  const expired = walletTip >= sale.expiryHeight;
  if (sale.publicationPending && !expired) return { kind: 'submitting' };
  const response = await fetch(`${endpoint(chain).explorer}/api/tx/${sale.txid}`, { signal }).catch(() => undefined);
  if (response?.status === 404) return expired ? { kind: 'expired' } : { kind: 'pending' };
  if (!response?.ok) return failure('dex_unavailable');
  const tx: unknown = await response.json().catch(() => undefined);
  if (!object(tx) || tx.txid !== sale.txid) return failure('invalid_response');
  if (tx.confirmations === 0 || (tx.confirmations === undefined && tx.blockhash === undefined))
    return expired ? { kind: 'expired' } : { kind: 'pending' };
  const confirmations = tx.confirmations;
  if (typeof confirmations !== 'number' || !Number.isSafeInteger(confirmations) || confirmations < 1 ||
      typeof tx.blockhash !== 'string' || !hash.test(tx.blockhash)) return failure('invalid_response');
  if (!confirmedAnchor(tx, sale, seller)) return failure('seller_funding_invalid');

  const relay = await cate20Intent(chain, sale.txid, signal);
  if (relay.kind === 'error') {
    if (relay.code === 'intent_not_found') return expired ? { kind: 'expired' } : { kind: 'pending_relay', confirmations };
    if (relay.code === 'relay_unavailable') return failure('dex_unavailable');
    if (relay.code === 'relay_starting' || relay.code === 'relay_sync_failed') return failure('relay_stale');
    return failure('invalid_response');
  }
  const accepted = relay.intent;
  if (!matchesSellerTerms(sale, seller, accepted)) return failure('intent_transaction_mismatch');
  if (accepted.acceptedHeight < 1 || accepted.tip !== accepted.scannedHeight || accepted.tip < walletTip ||
      accepted.confirmations !== confirmations || (confirmations === 1 && accepted.scannedHash !== tx.blockhash))
    return failure('relay_stale');
  if (sale.listed || (sale.publicationPending && accepted.status === 'filled'))
    return listedStatus(chain, sale, accepted, walletTip, signal);
  if (accepted.status === 'filled') return { kind: 'filled', fillTxid: accepted.fillTxid };
  if (expired || accepted.tip >= sale.expiryHeight) return { kind: 'expired' };
  if (accepted.tip !== walletTip) return failure('relay_stale');

  const dex = await cate20DexReady(chain, sale.txid, signal);
  if (dex.kind === 'error') {
    if (dex.code === 'intent_not_ready') return { kind: 'pending_relay', confirmations };
    return failure(dex.code === 'offer_not_found' ? 'request_rejected' : dex.code);
  }
  if (!matchesSellerTerms(sale, seller, dex.data)) return failure('intent_transaction_mismatch');
  if (dex.data.tip !== accepted.tip || dex.data.scannedHeight !== accepted.scannedHeight ||
      dex.data.scannedHash !== accepted.scannedHash || dex.data.acceptedHeight !== accepted.acceptedHeight ||
      dex.data.intentActivationHeight !== accepted.intentActivationHeight) return failure('relay_stale');
  return { kind: 'ready', confirmations, tip: accepted.tip };
}
