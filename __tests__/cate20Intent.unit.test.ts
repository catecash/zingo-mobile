import { ChainNameEnum } from '@app/AppState';
import { cate20DexPlatform, cate20Intent } from '@app/services/cate20';

const txid = 'ab'.repeat(32);
const hash = 'cd'.repeat(32);
const account = 'ef'.repeat(20);
const accepted = {
  network: 'devnet',
  id: `${txid}:1`,
  txid,
  anchorVout: 1,
  seller: account,
  ticker: 'IOSDVQ',
  amount: '100000000',
  priceCatemoto: '5000',
  nonce: '2',
  expiryHeight: 47137,
  acceptedHeight: 46139,
  status: 'accepted',
  scannedHeight: 46140,
  scannedHash: hash,
  tip: 46140,
  confirmations: 2,
  intentActivationHeight: 29523,
};

test('Tests that Mainnet trading stays on iOS while the Android binding is pending.', () => {
  expect(cate20DexPlatform(ChainNameEnum.catecashMainnetChainName, 'ios')).toBe(true);
  expect(cate20DexPlatform(ChainNameEnum.catecashMainnetChainName, 'android')).toBe(false);
  expect(cate20DexPlatform(ChainNameEnum.catecashTestnetChainName, 'android')).toBe(false);
  expect(cate20DexPlatform(ChainNameEnum.catecashDevnetChainName, 'android')).toBe(true);
});

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Devnet intent lookup', () => {
  afterEach(() => jest.restoreAllMocks());

  test('reads accepted and expired intents with decimal string prices', async () => {
    const fetcher = jest.spyOn(global, 'fetch');
    fetcher.mockResolvedValueOnce(reply(200, accepted));
    const first = await cate20Intent(
      ChainNameEnum.catecashDevnetChainName,
      txid,
    );
    expect(first).toEqual({ kind: 'intent', intent: accepted });
    expect(fetcher).toHaveBeenCalledWith(
      `https://relay-devnet.catecash.com/intent/${txid}`,
    );

    const expired = {
      ...accepted,
      status: 'expired',
      scannedHeight: 47138,
      tip: 47138,
      confirmations: 1000,
    };
    fetcher.mockResolvedValueOnce(reply(200, expired));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({ kind: 'intent', intent: expired });
  });

  test('requires the fill fields for a filled intent', async () => {
    const filled = {
      ...accepted,
      status: 'filled',
      fillTxid: '12'.repeat(32),
      filledHeight: 46143,
      buyer: '34'.repeat(20),
      scannedHeight: 46144,
      tip: 46144,
      confirmations: 6,
    };
    const fetcher = jest.spyOn(global, 'fetch');
    fetcher.mockResolvedValueOnce(reply(200, filled));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({ kind: 'intent', intent: filled });
    fetcher.mockResolvedValueOnce(reply(200, { ...filled, buyer: undefined }));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({
      kind: 'error',
      code: 'invalid_intent_response',
      errorKey: 'cate20-intent.invalid-response',
    });
  });

  test('returns the coded missing-intent and startup failures', async () => {
    const fetcher = jest.spyOn(global, 'fetch');
    fetcher.mockResolvedValueOnce(reply(404, { error: 'intent_not_found' }));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({
      kind: 'error',
      code: 'intent_not_found',
      errorKey: 'cate20-intent.not-found',
    });
    fetcher.mockResolvedValueOnce(reply(503, { error: 'relay_starting' }));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({
      kind: 'error',
      code: 'relay_starting',
      errorKey: 'cate20-intent.relay-starting',
    });
    fetcher.mockResolvedValueOnce(reply(503, { error: 'relay_sync_failed' }));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({
      kind: 'error',
      code: 'relay_sync_failed',
      errorKey: 'cate20-intent.relay-sync-failed',
    });
  });

  test('rejects malformed prices, identities, and error responses', async () => {
    const fetcher = jest.spyOn(global, 'fetch');
    for (const body of [
      { ...accepted, priceCatemoto: undefined },
      { ...accepted, priceCatemoto: 5000 },
      { ...accepted, priceCatemoto: '5e3' },
      { ...accepted, txid: '12'.repeat(32) },
      { ...accepted, status: 'expired' },
    ]) {
      fetcher.mockResolvedValueOnce(reply(200, body));
      expect(
        await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
      ).toEqual({
        kind: 'error',
        code: 'invalid_intent_response',
        errorKey: 'cate20-intent.invalid-response',
      });
    }
    fetcher.mockResolvedValueOnce(reply(404, { error: 'unknown' }));
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, txid),
    ).toEqual({
      kind: 'error',
      code: 'invalid_intent_response',
      errorKey: 'cate20-intent.invalid-response',
    });
  });

  test('checks the network and ID before fetching', async () => {
    const fetcher = jest.spyOn(global, 'fetch');
    expect(
      await cate20Intent(ChainNameEnum.noneChainName, txid),
    ).toEqual({
      kind: 'error',
      code: 'unsupported_network',
      errorKey: 'cate20-intent.unsupported-network',
    });
    expect(
      await cate20Intent(ChainNameEnum.catecashDevnetChainName, 'bad'),
    ).toEqual({
      kind: 'error',
      code: 'invalid_intent_id',
      errorKey: 'cate20-intent.invalid-id',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  test('Tests that Testnet intent lookup rejects a Devnet response.', async () => {
    const fetcher = jest.spyOn(global, 'fetch');
    fetcher.mockResolvedValueOnce(reply(200, { ...accepted, network: 'testnet' }));
    expect(await cate20Intent(ChainNameEnum.catecashTestnetChainName, txid))
      .toEqual({ kind: 'intent', intent: { ...accepted, network: 'testnet' } });
    expect(fetcher).toHaveBeenCalledWith(`https://relay-testnet.catecash.com/intent/${txid}`);
    fetcher.mockResolvedValueOnce(reply(200, accepted));
    expect(await cate20Intent(ChainNameEnum.catecashTestnetChainName, txid))
      .toMatchObject({ kind: 'error', code: 'invalid_intent_response' });
  });

  test('Tests that Mainnet intent lookup accepts only a Mainnet response.', async () => {
    const fetcher = jest.spyOn(global, 'fetch');
    const mainnet = { ...accepted, network: 'mainnet' };
    fetcher.mockResolvedValueOnce(reply(200, mainnet));
    expect(await cate20Intent(ChainNameEnum.catecashMainnetChainName, txid))
      .toEqual({ kind: 'intent', intent: mainnet });
    expect(fetcher).toHaveBeenCalledWith(`https://relay.catecash.com/intent/${txid}`);
    fetcher.mockResolvedValueOnce(reply(200, accepted));
    expect(await cate20Intent(ChainNameEnum.catecashMainnetChainName, txid))
      .toMatchObject({ kind: 'error', code: 'invalid_intent_response' });
  });
});
