import { Buffer } from 'buffer';
import type { Cate20DexSignedIntentOffer } from '@app/services/cate20Dex';
import { sellerOfferHash } from '@app/services/cate20SellerStore';
import { ChainNameEnum } from '@app/AppState';
import { checkSellerReadiness, matchesSellerIntent } from '@app/services/cate20SellerReadiness';

const chain = ChainNameEnum.catecashDevnetChainName;
const txid = 'd5d32839fb348a51ff745017d02ec9d9a4f7cc4abea8308735f518060ee584d6';
const seller = 'f2a9318acea09b42fe65fd1660633397c9ad4517';
const blockhash = '071a3956aa455aba20b277823e2b1c5f673e0fb7f350b365b56eeaee8a474f80';
const terms = { ticker: 'IOSDVQ', amount: '1', nonce: '4', priceCatemoto: '1000', expiryHeight: 47344 };
const sale = { ...terms, txid, seller: 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v', anchorCatemoto: '2000', uncertain: true };
const anchor = { n: 1, valueZat: 2000, scriptPubKey: { hex: `76a914${seller}88ac` } };
const tx = { txid, blockhash, confirmations: 1, vout: [{ n: 0 }, anchor] };
const tip = 46846;
const accepted = { ...terms, network: 'devnet', txid, id: txid + ':1', seller, anchorVout: 1,
  acceptedHeight: tip, scannedHeight: tip, scannedHash: blockhash, tip, status: 'accepted',
  confirmations: 1, intentActivationHeight: 29523 } as const;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const check = (height = tip) => checkSellerReadiness(chain, sale, height);

afterEach(() => jest.restoreAllMocks());

test('Tests that a single confirmed anchor enables listing when both services agree on the canonical tip.', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(tx))
    .mockResolvedValueOnce(reply(accepted)).mockResolvedValueOnce(reply(accepted));
  const { signal } = new AbortController();
  await expect(checkSellerReadiness(chain, sale, tip, signal)).resolves.toEqual({ kind: 'ready', confirmations: 1, tip });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    `https://scan-devnet.catecash.com/api/tx/${txid}`,
    `https://relay-devnet.catecash.com/intent/${txid}`,
    `https://relay-devnet.catecash.com/dex/intents/${txid}/ready`,
  ]);
  for (const [, options] of fetcher.mock.calls) expect(options?.signal).toBe(signal);
  expect(matchesSellerIntent(sale, accepted)).toBe(true);
});

test('Tests that a mismatched seller checksum blocks requests before lookup.', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  await expect(checkSellerReadiness(chain, { ...sale, seller: sale.seller.slice(0, -1) + 'w' }, tip))
    .resolves.toMatchObject({ code: 'intent_transaction_mismatch' });
  expect(fetcher).not.toHaveBeenCalled();
});

test('Tests that each unconfirmed transaction stays pending until the explorer confirms it.', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({}, 404))
    .mockResolvedValueOnce(reply({ txid, confirmations: 0 })).mockResolvedValueOnce(reply({ txid }));
  for (let i = 0; i < 3; i++) await expect(check()).resolves.toEqual({ kind: 'pending' });
});

test('Tests that a confirmed transaction waits when the relay has yet to accept it.', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(tx))
    .mockResolvedValueOnce(reply({ error: 'intent_not_found' }, 404));
  await expect(check()).resolves.toEqual({ kind: 'pending_relay', confirmations: 1 });
});

test.each([
  { n: 2 }, { valueZat: 1999 }, { scriptPubKey: { hex: '76a914' + 'ab'.repeat(20) + '88ac' } },
])('Tests that the anchor is rejected when its output changes to %j.', async change => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ ...tx, vout: [{ n: 0 }, { ...anchor, ...change }] }));
  await expect(check()).resolves.toMatchObject({ code: 'seller_funding_invalid' });
});

test.each([
  { seller: 'ab'.repeat(20) }, { nonce: '5' }, { ticker: 'CAT' }, { amount: '2' },
  { priceCatemoto: '1001' }, { expiryHeight: 47345 },
])('Tests that listing stops when the DEX changes %j.', async change => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(tx)).mockResolvedValueOnce(reply(accepted))
    .mockResolvedValueOnce(reply({ ...accepted, ...change }));
  expect(matchesSellerIntent(sale, { ...accepted, ...change })).toBe(false);
  await expect(check()).resolves.toMatchObject({ code: 'intent_transaction_mismatch' });
});

test.each([{ id: txid + ':2' }, { txid: 'ac'.repeat(32) }, { confirmations: 0 }, { anchorVout: 2 }])(
  'Tests that readiness rejects malformed relay metadata %j.', async change => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(tx)).mockResolvedValueOnce(reply({ ...accepted, ...change }));
    await expect(check()).resolves.toMatchObject({ code: 'invalid_response' });
  },
);

test('Tests that stale relay heights and a conflicting DEX tip hash prevent listing.', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  for (const height of [tip + 1, tip - 1, tip]) {
    fetcher.mockResolvedValueOnce(reply(tx)).mockResolvedValueOnce(reply(accepted));
    if (height === tip) fetcher.mockResolvedValueOnce(reply({ ...accepted, scannedHash: 'fe'.repeat(32) }));
    await expect(check(height)).resolves.toMatchObject({ code: 'relay_stale' });
  }
});

test('Tests that listing stops at the exact expiry block.', async () => {
  const height = sale.expiryHeight;
  const confirmations = height - tip + 1;
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ ...tx, confirmations }))
    .mockResolvedValueOnce(reply({ ...accepted, confirmations, scannedHeight: height, tip: height }));
  await expect(check(height)).resolves.toEqual({ kind: 'expired' });
});

test('Tests that a settled fill survives a restart after expiry.', async () => {
  const fillTxid = 'eae70158bdf73ba45d3d64a5490f302bf9c251ccbc43708dc44ca635d0c22de8';
  const filled = { ...accepted, status: 'filled', filledHeight: 46859, fillTxid,
    buyer: '59f3be4d71356adfc594f9c94dab2e68aba939a5', scannedHeight: 77435, tip: 77435, confirmations: 30590 };
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ ...tx, confirmations: filled.confirmations }))
    .mockResolvedValueOnce(reply(filled));
  await expect(check(filled.tip)).resolves.toEqual({ kind: 'filled', fillTxid });
});

const bytes = (hex: string) => [...Buffer.from(hex, 'hex')];
const pubkey = bytes('03b771e41956af4ceec417eb2571fd906c3f1996ef6f7f793c52f511485e3bf2ca');
const script = [9, 48, 6, 2, 1, 1, 2, 1, 1, 131, 33, ...pubkey];
const offer: Cate20DexSignedIntentOffer = {
  seller: [
    { txid: bytes(txid).reverse(), vout: 1, value_zat: 2000, pubkey, script_sig: script },
    { txid: bytes('ab'.repeat(32)), vout: 0, value_zat: 3000, pubkey, script_sig: script },
  ],
  intent_txid: bytes(txid),
  intent_record: bytes('43415453020101494f53445651000000000000000000000000000000000001000000000000000400000000000003e80000b8f0'),
  fill_record: bytes('43415453020201' + txid + '00000001'),
  expiry_height: sale.expiryHeight, payout_zat: 6000,
};
const listed = { ...sale, listed: true, uncertain: false, offerId: txid, offerHash: sellerOfferHash(offer) } as const;
const relayTip = { height: tip, hash: blockhash, source: 'relay' };
const fill = { txid: 'ea'.repeat(32), buyer: '59'.repeat(20) };
const filled = { ...accepted, status: 'filled', fillTxid: fill.txid, buyer: fill.buyer, filledHeight: tip + 1,
  tip: tip + 1, scannedHeight: tip + 1, scannedHash: 'ab'.repeat(32), confirmations: 2 };

function mockListing(status: string, changes: Record<string, unknown> = {}, relay: { confirmations: number; tip: number } = accepted, overrides: Record<string, unknown> = {}) {
  const row = { id: txid, seller, intent: accepted, status, relayTip, offer, ...changes };
  const trade = { id: txid, status, relayTip, txid: changes.txid ?? null, confirmations: changes.confirmations ?? 0,
    ...overrides };
  return jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply({ ...tx, confirmations: relay.confirmations }))
    .mockResolvedValueOnce(reply(relay))
    .mockResolvedValueOnce(reply(trade))
    .mockResolvedValueOnce(reply(row));
}

test('Tests that the seller sees an open offer only after a fresh status and the matching signed row.', async () => {
  const fetcher = mockListing('open');
  const { signal } = new AbortController();
  await expect(checkSellerReadiness(chain, listed, tip, signal)).resolves.toEqual({ kind: 'open', confirmations: 1, tip });
  expect(fetcher.mock.calls.slice(2).map(([url]) => url)).toEqual([
    `https://relay-devnet.catecash.com/dex/offers/${txid}/status`,
    `https://relay-devnet.catecash.com/dex/offers/${txid}`,
  ]);
  for (const [, options] of fetcher.mock.calls) expect(options?.signal).toBe(signal);
});

test.each([
  ['spent', {}, { kind: 'failed', code: 'spent' }],
  ['stale', {}, { kind: 'error', code: 'relay_stale' }],
  ['submitting', {}, { kind: 'submitting' }],
  ['broadcast', fill, { kind: 'broadcast', fillTxid: fill.txid }],
  ['pending_relay', { ...fill, confirmations: 1 }, { kind: 'pending_relay', confirmations: 1 }],
  ['relay_inert', { ...fill, confirmations: 1 }, { kind: 'failed', code: 'relay_inert' }],
  ['complete', { ...fill, confirmations: 1 }, { kind: 'error', code: 'relay_stale' }],
] as const)('Tests that a listed intent tracks the DEX when the status is %s.', async (status, changes, expected) => {
  mockListing(status, changes);
  await expect(checkSellerReadiness(chain, listed, tip)).resolves.toEqual(expected);
});

test('Tests that a fill requires matching DEX and relay confirmations, transaction and buyer.', async () => {
  mockListing('complete', { ...fill, confirmations: 1 }, filled);
  await expect(checkSellerReadiness(chain, listed, filled.tip)).resolves.toEqual({ kind: 'filled', fillTxid: fill.txid });
});

test.each([{ txid: 'bb'.repeat(32) }, { buyer: 'cc'.repeat(20) }])(
  'Tests that a different DEX fill blocks completion when %j changes.', async changes => {
    mockListing('complete', { ...fill, ...changes, confirmations: 1 }, filled);
    await expect(checkSellerReadiness(chain, listed, filled.tip)).resolves.toMatchObject({ code: 'intent_transaction_mismatch' });
  },
);

test('Tests that an unconfirmed intent leaves open status after a reorganization.', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ txid, confirmations: 0 }));
  await expect(checkSellerReadiness(chain, listed, tip)).resolves.toEqual({ kind: 'pending' });
});

test('Tests that a mismatched signed offer cannot replace a stored listing.', async () => {
  mockListing('open');
  await expect(checkSellerReadiness(chain, { ...listed, offerHash: 'aa'.repeat(32) }, tip))
    .resolves.toMatchObject({ code: 'intent_transaction_mismatch' });
});

test('Tests that a stale status cannot override a newer DEX offer.', async () => {
  mockListing('open', {}, accepted, { status: 'stale' });
  await expect(checkSellerReadiness(chain, listed, tip)).resolves.toMatchObject({ code: 'relay_stale' });
});

test('Tests that a newer open intent can keep the relay tip recorded at publication.', async () => {
  const latest = { ...accepted, tip: tip + 2, scannedHeight: tip + 2, confirmations: 3, scannedHash: 'cd'.repeat(32) };
  mockListing('open', { intent: latest }, latest);
  await expect(checkSellerReadiness(chain, listed, latest.tip)).resolves.toEqual({
    kind: 'open', confirmations: 3, tip: latest.tip,
  });
});

test('Tests that the listed offer expires at the relay boundary.', async () => {
  const height = sale.expiryHeight;
  const latest = { ...accepted, tip: height, scannedHeight: height, confirmations: height - tip + 1 };
  mockListing('expired', {}, latest);
  await expect(checkSellerReadiness(chain, listed, height)).resolves.toEqual({ kind: 'expired' });
});

test('Tests that a missing offer stops listing after the DEX confirms its absence.', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(tx)).mockResolvedValueOnce(reply(accepted))
    .mockResolvedValueOnce(reply({ error: 'offer_not_found' }, 404));
  await expect(checkSellerReadiness(chain, listed, tip)).resolves.toEqual({ kind: 'failed', code: 'offer_not_found' });
});

test('Tests that an unresolved publication cannot become ready to sign a second time.', async () => {
  const pending = { ...listed, listed: undefined, publicationPending: true } as const;
  const fetcher = jest.spyOn(global, 'fetch');
  await expect(checkSellerReadiness(chain, pending, tip)).resolves.toEqual({ kind: 'submitting' });
  expect(fetcher).not.toHaveBeenCalled();
});
