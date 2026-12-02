import { parseOfferAmount } from '../app/walletBackend/swapAmount';

test('Tests that a variable Catecoin offer retains the 100:1 base-unit ratio when entered with six decimals.', () => {
  expect(parseOfferAmount('12.345678')).toBe(12_345_678n);
  expect(parseOfferAmount('100')).toBe(100_000_000n);
  expect(parseOfferAmount('20000000')).toBe(20_000_000_000_000n);
});

test('Tests that the wallet rejects amounts outside the CATE signer range or mint precision.', () => {
  for (const input of ['0.999999', '20000000.000001', '1.0000001', '1e2', '-1']) {
    expect(parseOfferAmount(input)).toBeUndefined();
  }
});
