import { parseCate20DexIntentPreview } from '@app/walletBackend/types/Cate20DexIntentPreview';

const funding = '9007199254740993';
const change = String(BigInt(funding) - 3000n);
const preview = {
  rawHex: '00', seller: 'seller-address', ticker: 'CAT', amount: '1', nonce: '2',
  priceCatemoto: funding, feeCatemoto: '1000',
  anchorCatemoto: '2000', requiredCatemoto: '3000',
  fundingTxid: 'ab'.repeat(32), fundingVout: 0,
  fundingCatemoto: funding, changeCatemoto: change,
  expiryHeight: 100, anchorVout: 1,
};

test('Tests that the preview keeps catemoto above the JavaScript safe integer as decimal strings.', () => {
  expect(parseCate20DexIntentPreview(preview)).toEqual({ kind: 'preview', preview });
});

test('Tests that exact funding has zero change when the input covers the anchor and fee exactly', () => {
  const exact = { ...preview, fundingCatemoto: '3000', changeCatemoto: '0' };
  expect(parseCate20DexIntentPreview(exact)).toEqual({ kind: 'preview', preview: exact });
});

test.each([
  { requiredCatemoto: '3001' },
  { feeCatemoto: '1001' },
  { feeCatemoto: '0', anchorCatemoto: '3000' },
  { fundingCatemoto: '2999', changeCatemoto: '0' },
  { fundingCatemoto: '3000', changeCatemoto: '1' },
  { fundingCatemoto: '4000', changeCatemoto: '0' },
  { fundingCatemoto: '4000', changeCatemoto: '999' },
  { fundingCatemoto: '4000', changeCatemoto: '1001' },
  { changeCatemoto: undefined },
  { changeCatemoto: '-1' },
  { fundingCatemoto: '18446744073709551616' },
  { changeCatemoto: '18446744073709551615' },
])('Tests that the parser rejects the preview when funding fields contain %j', fields => {
  expect(parseCate20DexIntentPreview({ ...preview, ...fields }))
    .toEqual({ kind: 'error', code: 'invalid_preview' });
});

test('Tests that the preview accepts the unsigned 64-bit boundary.', () => {
  const limit = (2n ** 64n - 1n).toString();
  const edge = { ...preview, fundingCatemoto: limit,
    changeCatemoto: (BigInt(limit) - 3000n).toString() };
  expect(parseCate20DexIntentPreview(edge)).toEqual({ kind: 'preview', preview: edge });
});

test.each(['', '01', '-1', '1.5', '18446744073709551616'])(
  'Tests that malformed catemoto %s is rejected.', text => {
    expect(parseCate20DexIntentPreview({ ...preview, feeCatemoto: text }))
      .toEqual({ kind: 'error', code: 'invalid_preview' });
  },
);

test.each([0, 2, 1.5, 0x100000000])(
  'Tests that anchor output index %s is rejected.', index => {
    expect(parseCate20DexIntentPreview({ ...preview, anchorVout: index }))
      .toEqual({ kind: 'error', code: 'invalid_preview' });
  },
);

test('Tests that an overflowing funding sum and a fractional expiry are rejected.', () => {
  const limit = (2n ** 64n - 1n).toString();
  expect(parseCate20DexIntentPreview({ ...preview, anchorCatemoto: limit }))
    .toEqual({ kind: 'error', code: 'invalid_preview' });
  expect(parseCate20DexIntentPreview({ ...preview, expiryHeight: 100.5 }))
    .toEqual({ kind: 'error', code: 'invalid_preview' });
});
