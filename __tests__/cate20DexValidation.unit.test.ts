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
} from '@app/services/cate20Dex';
import type {
  Cate20DexCoin,
  Cate20DexSignedIntentOffer,
} from '@app/services/cate20Dex';

const chain = ChainNameEnum.catecashDevnetChainName;
const txid = 'ab'.repeat(32);
const hash = 'cd'.repeat(32);
const seller = 'ef'.repeat(20);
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
  pubkey: [2, ...Array(32).fill(1)],
  script_sig: [],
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
