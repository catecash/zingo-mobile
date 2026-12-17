import { ChainNameEnum } from '@app/AppState';
import { cate20RelayStatus } from '@app/services/cate20';
import {
  cate20DexReady,
  cate20DexListedIntent,
  cate20DexOfferSummaries,
  cate20DexOfferDetails,
  cate20DexFullSignedOffer,
  cate20DexPublishedOffer,
  cate20DexBroadcastFill,
  cate20DexVerifiedPurchase,
  parseCate20DexCompletedFill,
} from '@app/services/cate20Dex';
import type {
  Cate20DexCoin,
  Cate20DexSignedIntentOffer,
} from '@app/services/cate20Dex';

const chain = ChainNameEnum.catecashDevnetChainName;
const txid = 'ab'.repeat(32);
const hash = 'cd'.repeat(32);
const seller = '751e76e8199196d454941c45d1b3a323f1433bd6';
const pubkey = [...Buffer.from('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798', 'hex')];
const genesis =
  '6b9c4d783359202111571c123309b2c0511d1bf9036f74dee4921f04e1f0a9cf';
const intent = {
  network: 'devnet',
  id: `${txid}:1`,
  txid,
  anchorVout: 1,
  seller,
  ticker: 'SALE',
  amount: '100',
  priceCatemoto: '1000',
  nonce: '0',
  expiryHeight: 100,
  acceptedHeight: 40,
  status: 'accepted',
  scannedHeight: 50,
  scannedHash: hash,
  tip: 50,
  confirmations: 11,
  intentActivationHeight: 1,
};
const relayTip = { height: 50, hash, source: 'http://relay.example' };
const coin = (
  tx: number[],
  vout: number,
  value_zat: number,
): Cate20DexCoin => ({
  txid: tx,
  vout,
  value_zat,
  pubkey,
  script_sig: [9, 48, 6, 2, 1, 1, 2, 1, 1, 131, 33, ...pubkey],
});
const record =
  '4341545302010153414c4500000000' +
  '00'.repeat(15) +
  '64' +
  '00'.repeat(8) +
  '00000000000003e8' +
  '00000064';
const signed: Cate20DexSignedIntentOffer = {
  seller: [
    coin(Array(32).fill(0xab), 1, 2000),
    coin(Array(32).fill(0x12), 0, 3000),
  ],
  intent_txid: Array(32).fill(0xab),
  intent_record: [...Buffer.from(record, 'hex')],
  fill_record: [...Buffer.from('43415453020201' + txid + '00000001', 'hex')],
  payout_zat: 6000,
  expiry_height: 100,
};
const awaiting = {
  id: txid,
  intent,
  seller,
  relayTip,
  status: 'awaiting_signature',
};
const open = { ...awaiting, status: 'open', offer: signed };
const summary = { ...awaiting, status: 'open', sale: null, txid: null };
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

afterEach(() => jest.restoreAllMocks());

test('relay status accepts only the configured Devnet chain state', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  const status = {
    network: 'devnet',
    genesis,
    scannedHeight: 50,
    tip: 50,
    scannedHash: hash,
    intentActivationHeight: 1,
  };
  fetcher.mockResolvedValueOnce(reply(status));
  expect(await cate20RelayStatus(chain)).toEqual({
    kind: 'relayStatus',
    status: { kind: 'ready', ...status },
  });
  fetcher.mockResolvedValueOnce(reply({ ...status, genesis: 'ab'.repeat(32) }));
  expect(await cate20RelayStatus(chain)).toMatchObject({
    kind: 'error',
    code: 'invalid_intent_response',
  });
  fetcher.mockResolvedValueOnce(reply({ error: 'relay_starting' }, 503));
  expect(await cate20RelayStatus(chain)).toMatchObject({
    kind: 'error',
    code: 'relay_starting',
  });
});

test('Tests that Testnet relay status uses the pinned genesis.', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  const status = { network: 'testnet',
    genesis: '15999c77e978a180c2f3fe2ec8478f8123e5c923f20bedaaf1b156fc38c4dda2',
    scannedHeight: 50, tip: 50, scannedHash: hash, intentActivationHeight: 1 };
  fetcher.mockResolvedValueOnce(reply(status));
  expect(await cate20RelayStatus(ChainNameEnum.catecashTestnetChainName))
    .toEqual({ kind: 'relayStatus', status: { kind: 'ready', ...status } });
  fetcher.mockResolvedValueOnce(reply({ ...status, genesis }));
  expect(await cate20RelayStatus(ChainNameEnum.catecashTestnetChainName))
    .toMatchObject({ kind: 'error', code: 'invalid_intent_response' });
});

test('Tests that Mainnet relay status uses the pinned genesis.', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  const status = { network: 'mainnet',
    genesis: '050bf7476db81684aeb38337fc931bd8bc4480fde43fb0a14fef172f85c5c323',
    scannedHeight: 50, tip: 50, scannedHash: hash, intentActivationHeight: 1 };
  fetcher.mockResolvedValueOnce(reply(status));
  expect(await cate20RelayStatus(ChainNameEnum.catecashMainnetChainName))
    .toEqual({ kind: 'relayStatus', status: { kind: 'ready', ...status } });
  fetcher.mockResolvedValueOnce(reply({ ...status, genesis }));
  expect(await cate20RelayStatus(ChainNameEnum.catecashMainnetChainName))
    .toMatchObject({ kind: 'error', code: 'invalid_intent_response' });
});

test('Tests that Testnet offers require the Testnet record tag.', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  const testnetIntent = { ...intent, network: 'testnet' };
  const testnetOffer = { ...signed,
    intent_record: [ ...signed.intent_record.slice(0, 6), 2, ...signed.intent_record.slice(7) ],
    fill_record: [ ...signed.fill_record.slice(0, 6), 2, ...signed.fill_record.slice(7) ] };
  const row = { ...open, intent: testnetIntent, offer: testnetOffer };
  fetcher.mockResolvedValueOnce(reply(row));
  expect(await cate20DexFullSignedOffer(ChainNameEnum.catecashTestnetChainName, txid))
    .toEqual({ kind: 'signedOffer', data: row });
  fetcher.mockResolvedValueOnce(reply({ ...row, offer: signed }));
  expect(await cate20DexFullSignedOffer(ChainNameEnum.catecashTestnetChainName, txid))
    .toMatchObject({ kind: 'error', code: 'invalid_response' });
});

test('Tests that Mainnet offers require the Mainnet record tag.', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  const mainnetIntent = { ...intent, network: 'mainnet' };
  const mainnetOffer = { ...signed,
    intent_record: [...signed.intent_record.slice(0, 6), 3, ...signed.intent_record.slice(7)],
    fill_record: [...signed.fill_record.slice(0, 6), 3, ...signed.fill_record.slice(7)] };
  const row = { ...open, intent: mainnetIntent, offer: mainnetOffer };
  fetcher.mockResolvedValueOnce(reply(row));
  expect(await cate20DexFullSignedOffer(ChainNameEnum.catecashMainnetChainName, txid))
    .toEqual({ kind: 'signedOffer', data: row });
  fetcher.mockResolvedValueOnce(reply({ ...row, offer: signed }));
  expect(await cate20DexFullSignedOffer(ChainNameEnum.catecashMainnetChainName, txid))
    .toMatchObject({ kind: 'error', code: 'invalid_response' });
});

test('DEX readiness accepts a confirmed intent and distinguishes stale relay', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  fetcher.mockResolvedValueOnce(reply(intent));
  expect(await cate20DexReady(chain, txid)).toEqual({
    kind: 'readyIntent',
    data: intent,
  });
  fetcher.mockResolvedValueOnce(reply({ error: 'relay_stale' }, 400));
  expect(await cate20DexReady(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'relay_stale',
  });
  fetcher.mockResolvedValueOnce(reply({ error: 'request_rejected' }, 400));
  expect(await cate20DexReady(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'request_rejected',
  });
  fetcher.mockResolvedValueOnce(reply({ ...intent, status: 'expired' }));
  expect(await cate20DexReady(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'invalid_response',
  });
});

test('listings accept existing open rows and reject malformed relay tips', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  fetcher.mockResolvedValueOnce(reply(awaiting, 201));
  expect(await cate20DexListedIntent(chain, txid)).toEqual({
    kind: 'listing',
    data: awaiting,
  });
  fetcher.mockResolvedValueOnce(reply(open, 201));
  expect(await cate20DexListedIntent(chain, txid)).toEqual({
    kind: 'listing',
    data: open,
  });
  fetcher.mockResolvedValueOnce(
    reply({ ...open, relayTip: { ...relayTip, hash: 'bad' } }, 201),
  );
  expect(await cate20DexListedIntent(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'invalid_response',
  });
});

test('summary data cannot satisfy the full signed offer lookup', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  fetcher.mockResolvedValueOnce(reply([summary]));
  expect(await cate20DexOfferSummaries(chain)).toEqual({
    kind: 'offerSummaries',
    data: [summary],
  });
  fetcher.mockResolvedValueOnce(reply(summary));
  expect(await cate20DexFullSignedOffer(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'invalid_response',
  });
  fetcher.mockResolvedValueOnce(reply(awaiting));
  expect(await cate20DexFullSignedOffer(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'intent_not_ready',
  });
  fetcher.mockResolvedValueOnce(reply(open));
  expect(await cate20DexFullSignedOffer(chain, txid)).toEqual({
    kind: 'signedOffer',
    data: open,
  });
  fetcher.mockResolvedValueOnce(reply({ ...open, status: 'expired' }));
  expect(await cate20DexFullSignedOffer(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'intent_not_ready',
  });
  fetcher.mockResolvedValueOnce(
    reply({ ...open, offer: { ...signed, payout_zat: 6001 } }),
  );
  expect(await cate20DexOfferDetails(chain, txid)).toMatchObject({
    kind: 'error',
    code: 'invalid_response',
  });
});

test.each([
  ['seller key', { pubkey: [3, ...pubkey.slice(1)] }],
  ['missing signature', { script_sig: [] }],
  ['hash mode', { script_sig: [9, 48, 6, 2, 1, 1, 2, 1, 1, 1, 33, ...pubkey] }],
  ['malformed signature', { script_sig: [9, 48, 6, 2, 1, 1, 3, 1, 1, 131, 33, ...pubkey] }],
  ['duplicate outpoint', { txid: signed.seller[0].txid, vout: 1 }],
] as const)('Tests that offer validation rejects a changed %s.', async (_, change) => {
  const offer = { ...signed, seller: [signed.seller[0], { ...signed.seller[1], ...change }] };
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ ...open, offer }));
  await expect(cate20DexOfferDetails(chain, txid)).resolves.toMatchObject({ code: 'invalid_response' });
});

test.each([
  { id: 'fe'.repeat(32) }, { seller: 'ff'.repeat(20) }, { txid: 'ab'.repeat(32) },
  { status: 'spent' }, { relayTip: { ...relayTip, hash: 'ff'.repeat(32) } },
  { intent: { ...intent, tip: 51 } },
  { offer: { ...signed, seller: [signed.seller[0], { ...signed.seller[1], vout: 4 }] } },
])('Tests that an inconsistent open receipt blocks publication success (%j).', async change => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ ...open, ...change }, 201));
  await expect(cate20DexPublishedOffer(chain, signed)).resolves.toMatchObject({ code: 'invalid_response' });
});

test('seller and buyer submission responses require exact IDs and states', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  fetcher.mockResolvedValueOnce(reply(open, 201));
  expect(await cate20DexPublishedOffer(chain, signed)).toEqual({
    kind: 'publishedOffer',
    data: open,
  });
  const broadcast = {
    id: txid,
    status: 'broadcast',
    txid: '12'.repeat(32),
    relayTip,
  };
  fetcher.mockResolvedValueOnce(reply(broadcast));
  expect(
    await cate20DexBroadcastFill(chain, txid, signed.seller[0], 'abcd'),
  ).toEqual({
    kind: 'fillBroadcast',
    data: broadcast,
  });
  fetcher.mockResolvedValueOnce(reply({ ...broadcast, id: '12'.repeat(32) }));
  expect(
    await cate20DexBroadcastFill(chain, txid, signed.seller[0], 'abcd'),
  ).toMatchObject({ kind: 'error', code: 'invalid_response' });
});

const buyerCoin = { ...coin(Array(32).fill(1), 0, 3000), script_sig: [] };
const completed = {
  buyer: buyerCoin, rawHex: 'aabb', txid: 'ef'.repeat(32),
  feeCatemoto: '1000', changeCatemoto: '1000', requiredCatemoto: '2000',
};

test('Tests that funding can cover a purchase exactly or include non-dust change.', () => {
  expect(parseCate20DexCompletedFill(completed, seller, '1000')).toEqual(completed);
  const exact = { ...completed, buyer: { ...buyerCoin, value_zat: 2000 }, changeCatemoto: '0' };
  expect(parseCate20DexCompletedFill(exact, seller, '1000')).toEqual(exact);
  expect(parseCate20DexCompletedFill(completed, '08'.repeat(20), '1000')).toBeUndefined();
});

test.each([
  { rawHex: 'abc' }, { txid: 'ff' }, { feeCatemoto: 1000 }, { feeCatemoto: '0' },
  { feeCatemoto: '18446744073709551616' }, { requiredCatemoto: '2001' },
  { changeCatemoto: '0' }, { buyer: { ...buyerCoin, script_sig: [1] } },
  { changeCatemoto: '999', buyer: { ...buyerCoin, value_zat: 2999 } },
])('Tests that malformed completed purchase data is rejected (%j).', change => {
  expect(parseCate20DexCompletedFill({ ...completed, ...change }, seller, '1000')).toBeUndefined();
});

const openStatus = { id: txid, status: 'open', txid: summary.txid, confirmations: 0, relayTip };
const purchaseReplies = (relay = intent, ready = intent, status = openStatus, detail = open) =>
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(status)).mockResolvedValueOnce(reply(detail))
    .mockResolvedValueOnce(reply(relay)).mockResolvedValueOnce(reply(ready));

test('Tests that a purchase requires agreement between the relay, DEX and open listing.', async () => {
  const fetcher = purchaseReplies();
  await expect(cate20DexVerifiedPurchase(chain, txid, '01'.repeat(20), 50))
    .resolves.toEqual({ kind: 'signedOffer', data: open });
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(fetcher.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
});

test.each([
  { nonce: '1' }, { seller: '02'.repeat(20) }, { ticker: 'X' }, { amount: '12' },
  { priceCatemoto: '1' }, { expiryHeight: 99 }, { intentActivationHeight: 2 }, { scannedHash: txid },
])('Tests that inconsistent relay terms prevent buyer signing (%j).', async change => {
  purchaseReplies({ ...intent, ...change });
  await expect(cate20DexVerifiedPurchase(chain, txid, '01'.repeat(20), 50)).resolves.toMatchObject({ kind: 'error' });
});

test.each(['ready', 'wallet', 'seller', 'closed', 'stale'])(
  'Tests that invalid purchase readiness blocks signing (%s).', async reason => {
    purchaseReplies(intent, reason === 'ready' ? { ...intent, nonce: '2' } : intent,
      reason === 'closed' ? { ...openStatus, status: 'spent' } : openStatus,
      reason === 'stale' ? { ...open, intent: { ...intent, tip: 51 } } : open);
    await expect(cate20DexVerifiedPurchase(chain, txid, reason === 'seller' ? seller : '01'.repeat(20),
      reason === 'wallet' ? 51 : 50)).resolves.toMatchObject({ kind: 'error' });
  },
);

test.each([
  [400, 'request_rejected', 'invalid_response'],
  [500, 'outpoint_spent', 'invalid_response'],
  [400, 'outpoint_spent', 'request_rejected'],
] as const)('Tests that only known pre-broadcast rejections release a purchase (%i, %s).', async (status, error, code) => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ error }, status));
  await expect(cate20DexBroadcastFill(chain, txid, buyerCoin, 'abcd')).resolves.toMatchObject({ code });
});
