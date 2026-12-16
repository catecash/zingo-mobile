import type { FfiErrorCode } from '@app/walletBackend/ffi';
import type { Cate20DexClientErrorCode, Cate20DexIntentSubmissionErrorCode } from './cate20Dex';

export type Cate20DexErrorKey =
  | 'cate20-dex.invalid-terms'
  | 'cate20-dex-sell.balance-changed'
  | 'cate20-dex-sell.nonce-changed'
  | 'cate20-dex.relay-stale'
  | 'cate20-dex.active-intent'
  | 'cate20-intent.not-found'
  | 'cate20-dex.intent-expired'
  | 'cate20-dex.intent-not-ready'
  | 'cate20-dex.offer-not-found'
  | 'cate20-dex.spent-input'
  | 'cate20-dex.invalid-signature'
  | 'cate20-dex.insufficient-funds'
  | 'cate20-dex.broadcast-unknown'
  | 'cate20-dex.invalid-response'
  | 'cate20-dex.unavailable'
  | 'cate20-dex.request-rejected';

export function cate20DexErrorKey(
  code: FfiErrorCode | Cate20DexIntentSubmissionErrorCode | Cate20DexClientErrorCode | 'invalid_native_response',
): Cate20DexErrorKey {
  switch (code) {
    case 'invalid_anchor':
    case 'invalid_seller':
    case 'invalid_intent_terms':
    case 'DexInvalidTerms': return 'cate20-dex.invalid-terms';
    case 'DexStaleChain':
    case 'relay_stale': return 'cate20-dex.relay-stale';
    case 'active_intent': return 'cate20-dex.active-intent';
    case 'DexIntentMissing': return 'cate20-intent.not-found';
    case 'DexIntentExpired':
    case 'intent_expired': return 'cate20-dex.intent-expired';
    case 'stale_nonce': return 'cate20-dex-sell.nonce-changed';
    case 'insufficient_token_balance': return 'cate20-dex-sell.balance-changed';
    case 'seller_funding_invalid':
    case 'DexSpentInput': return 'cate20-dex.spent-input';
    case 'DexInvalidSignature': return 'cate20-dex.invalid-signature';
    case 'DexInsufficientFunds': return 'cate20-dex.insufficient-funds';
    case 'broadcast_unknown': return 'cate20-dex.broadcast-unknown';
    case 'intent_transaction_mismatch':
    case 'invalid_response': return 'cate20-dex.invalid-response';
    case 'invalid_native_response': return 'cate20-dex.invalid-response';
    case 'intent_not_ready': return 'cate20-dex.intent-not-ready';
    case 'offer_not_found': return 'cate20-dex.offer-not-found';
    case 'dex_unavailable':
    case 'node_unavailable': return 'cate20-dex.unavailable';
    default: return 'cate20-dex.request-rejected';
  }
}
