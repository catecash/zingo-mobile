import { ChainNameEnum } from '@app/AppState';
import {
  CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO,
  cate20DexNextNonce,
  cate20DexSubmitIntent,
  cate20DexIntentReady,
  cate20DexListIntent,
  cate20DexOffer,
  cate20DexOffers,
  cate20DexPollTradeStatus,
  cate20DexSubmitFill,
  cate20DexSubmitOffer,
  cate20DexTradeStatusRequest,
  cate20DexValidatedTradeStatus,
} from '@app/services/cate20Dex';
import type {
  Cate20DexCoin,
  Cate20DexSignedIntentOffer,
} from '@app/services/cate20Dex';

const chain = ChainNameEnum.catecashDevnetChainName;
const txid = 'ab'.repeat(32);
const base = 'https://relay-devnet.catecash.com/dex';
const coin: Cate20DexCoin = {
  txid: Array(32).fill(1),
  vout: 0,
  value_zat: 10_000,
  pubkey: [2, ...Array(32).fill(3)],
  script_sig: [],
};
const offer: Cate20DexSignedIntentOffer = {
  seller: [coin, coin],
  intent_txid: Array(32).fill(4),
  intent_record: [67, 65, 84, 83],
  fill_record: [67, 65, 84, 83],
  payout_zat: 6_000,
  expiry_height: 100,
};
const relayTip = { height: 50, hash: 'cd'.repeat(32), source: 'relay' };
const trade = (
  status: string,
  confirmations: number,
  nativeTxid: string | null,
) => ({
  id: txid,
  status,
  txid: nativeTxid,
  confirmations,
  relayTip,
});
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

afterEach(() => jest.restoreAllMocks());

test('Tests that a Testnet signed offer posts unchanged to the Testnet DEX.', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ id: txid }, 201));
  await cate20DexSubmitOffer(ChainNameEnum.catecashTestnetChainName, offer);
  expect(fetcher).toHaveBeenCalledWith('https://relay-testnet.catecash.com/dex/offers', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offer }),
  });
});

test('intent readiness calls the DEX GET route', async () => {
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'accepted' }), { status: 200 }),
    );

  expect(await cate20DexIntentReady(chain, txid)).toEqual({
    httpStatus: 200,
    body: { status: 'accepted' },
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/intents/${txid}/ready`, {
    method: 'GET',
    headers: undefined,
    body: undefined,
  });
});

test('listing calls the DEX POST route without a body', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
    new Response(JSON.stringify({ status: 'awaiting_signature' }), {
      status: 201,
    }),
  );

  expect(await cate20DexListIntent(chain, txid)).toEqual({
    httpStatus: 201,
    body: { status: 'awaiting_signature' },
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/intents/${txid}/list`, {
    method: 'POST',
    headers: undefined,
    body: undefined,
  });
});

test('intent submission sends the seller terms and editable anchor to the DEX', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ txid }, 201));
  const terms = { ticker: 'CAT', amount: '1', nonce: '4',
    priceCatemoto: '5000', expiryHeight: '200' };
  expect(CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO).toBe('2000');
  expect(await cate20DexSubmitIntent(chain, 'seller', terms, '3000', 'abcd')).toEqual({
    kind: 'submitted', txid,
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/intents`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source: 'seller', terms, anchorCatemoto: '3000', rawHex: 'abcd' }),
  });
});

test.each(['disconnect', 'missing-txid'])(
  'Tests that submission reports uncertainty when the POST ends with %s', async failure => {
    const fetcher = jest.spyOn(global, 'fetch');
    if (failure === 'disconnect') fetcher.mockRejectedValueOnce(new Error('disconnected'));
    else fetcher.mockResolvedValueOnce(reply({}, 201));
    const terms = { ticker: 'CAT', amount: '1', nonce: '4', priceCatemoto: '5000', expiryHeight: '200' };
    await expect(cate20DexSubmitIntent(chain, 'seller', terms, '2000', 'abcd')).resolves.toEqual({
      kind: 'error', code: 'broadcast_unknown',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);

test('intent submission returns a coded DEX rejection', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ error: 'active_intent' }, 400));
  const terms = { ticker: 'CAT', amount: '1', nonce: '4',
    priceCatemoto: '5000', expiryHeight: '200' };
  expect(await cate20DexSubmitIntent(chain, 'seller', terms, '2000', 'abcd')).toEqual({
    kind: 'error', code: 'active_intent',
  });
});

test('the app reads the next nonce from the current relay account', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ network: 'devnet',
    address: 'seller', protocolVersion: 3, scannedHeight: 100, tip: 100,
    nextNonce: '4', tokens: [] }));
  expect(await cate20DexNextNonce(chain, 'seller')).toBe('4');
});

test('the app rejects a nonce from a relay behind the chain', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply({ network: 'devnet',
    address: 'seller', protocolVersion: 3, scannedHeight: 99, tip: 100,
    nextNonce: '4', tokens: [] }));
  await expect(cate20DexNextNonce(chain, 'seller')).rejects.toMatchObject({
    code: 'relay_stale',
  });
});

test('offer summaries use the collection GET route', async () => {
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

  expect(await cate20DexOffers(chain)).toEqual({ httpStatus: 200, body: [] });
  expect(fetcher).toHaveBeenCalledWith(`${base}/offers`, {
    method: 'GET',
    headers: undefined,
    body: undefined,
  });
});

test('offer detail uses the individual GET route', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
    new Response(JSON.stringify({ id: txid, status: 'open' }), {
      status: 200,
    }),
  );

  expect(await cate20DexOffer(chain, txid)).toEqual({
    httpStatus: 200,
    body: { id: txid, status: 'open' },
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/offers/${txid}`, {
    method: 'GET',
    headers: undefined,
    body: undefined,
  });
});

test('seller offer POST sends only the signed offer', async () => {
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply({ status: 'open' }, 201));
  expect(await cate20DexSubmitOffer(chain, offer)).toEqual({
    httpStatus: 201,
    body: { status: 'open' },
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/offers`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offer }),
  });
});

test('buyer fill POST sends the buyer coin and completed raw transaction', async () => {
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply({ status: 'broadcast' }));
  expect(await cate20DexSubmitFill(chain, txid, coin, 'abcd')).toEqual({
    httpStatus: 200,
    body: { status: 'broadcast' },
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/offers/${txid}/fill`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ buyer: coin, rawHex: 'abcd' }),
  });
});

test('Tests that a spent seller output can stop a listing before any fill transaction exists.', () => {
  const spent = trade('spent', 0, null);
  expect(cate20DexValidatedTradeStatus({ httpStatus: 200, body: spent }, txid)).toEqual(spent);
  expect(cate20DexValidatedTradeStatus({ httpStatus: 200, body: { ...spent, confirmations: 1 } }, txid))
    .toBeUndefined();
});

test('status GET forwards cancellation to fetch', async () => {
  const controller = new AbortController();
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply(trade('broadcast', 0, '12'.repeat(32))));
  expect(
    await cate20DexTradeStatusRequest(chain, txid, controller.signal),
  ).toEqual({
    httpStatus: 200,
    body: trade('broadcast', 0, '12'.repeat(32)),
  });
  expect(fetcher).toHaveBeenCalledWith(`${base}/offers/${txid}/status`, {
    method: 'GET',
    headers: undefined,
    body: undefined,
    signal: controller.signal,
  });
});

test('polling reports broadcast and pending relay before DEX completion', async () => {
  const nativeTxid = '12'.repeat(32);
  const fetcher = jest.spyOn(global, 'fetch');
  fetcher.mockResolvedValueOnce(reply(trade('broadcast', 0, nativeTxid)));
  fetcher.mockResolvedValueOnce(reply(trade('pending_relay', 1, nativeTxid)));
  fetcher.mockResolvedValueOnce(reply(trade('complete', 2, nativeTxid)));
  const states: string[] = [];
  const result = await cate20DexPollTradeStatus(
    chain,
    txid,
    next => {
      states.push(next.status);
    },
    undefined,
    0,
  );
  expect(states).toEqual(['broadcast', 'pending_relay', 'complete']);
  expect(result).toEqual({
    kind: 'complete',
    trade: trade('complete', 2, nativeTxid),
  });
});

test('cancellation after native broadcast never reports completion', async () => {
  const controller = new AbortController();
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply(trade('broadcast', 0, '12'.repeat(32))));
  const states: string[] = [];
  const result = await cate20DexPollTradeStatus(
    chain,
    txid,
    next => {
      states.push(next.status);
      controller.abort();
    },
    controller.signal,
    0,
  );
  expect(states).toEqual(['broadcast']);
  expect(result).toEqual({ kind: 'cancelled' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('cancellation interrupts the wait before the next status request', async () => {
  const controller = new AbortController();
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply(trade('pending_relay', 1, '12'.repeat(32))));
  const pending = cate20DexPollTradeStatus(
    chain,
    txid,
    () => {
      setTimeout(() => controller.abort(), 0);
    },
    controller.signal,
    10_000,
  );
  expect(await pending).toEqual({ kind: 'cancelled' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('relay-inert status stops polling without reporting completion', async () => {
  const failed = trade('relay_inert', 1, '12'.repeat(32));
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(reply(failed));
  expect(await cate20DexPollTradeStatus(chain, txid, () => {})).toEqual({
    kind: 'stopped',
    trade: failed,
  });
});

test('malformed completion and missing offers do not report success', async () => {
  const fetcher = jest.spyOn(global, 'fetch');
  fetcher.mockResolvedValueOnce(reply(trade('complete', 0, null)));
  const onStatus = jest.fn();
  expect(await cate20DexPollTradeStatus(chain, txid, onStatus)).toEqual({
    kind: 'error',
    code: 'invalid_status_response',
    errorKey: 'cate20-dex.invalid-status',
  });
  expect(onStatus).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(reply({ error: 'offer_not_found' }, 404));
  expect(await cate20DexPollTradeStatus(chain, txid, onStatus)).toEqual({
    kind: 'error',
    code: 'offer_not_found',
    errorKey: 'cate20-dex.offer-not-found',
  });
});
