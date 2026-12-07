import { cate20DexErrorKey } from '@app/services/cate20DexErrorKey';

it.each([
  ['DexInvalidTerms', 'cate20-dex.invalid-terms'],
  ['DexStaleChain', 'cate20-dex.relay-stale'],
  ['DexIntentMissing', 'cate20-intent.not-found'],
  ['DexIntentExpired', 'cate20-dex.intent-expired'],
  ['DexSpentInput', 'cate20-dex.spent-input'],
  ['DexInvalidSignature', 'cate20-dex.invalid-signature'],
  ['DexInsufficientFunds', 'cate20-dex.insufficient-funds'],
  ['broadcast_unknown', 'cate20-dex.broadcast-unknown'],
  ['active_intent', 'cate20-dex.active-intent'],
] as const)('maps %s to a display key', (code, key) => {
  expect(cate20DexErrorKey(code)).toBe(key);
});

it('uses a generic display key for an unknown native failure', () => {
  expect(cate20DexErrorKey('Unknown')).toBe('cate20-dex.request-rejected');
});
