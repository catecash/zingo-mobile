import { sendSolana, solanaReceiveAddress } from '../app/walletBackend/solanaWallet';

jest.mock('@app/walletBackend/utils/walletUtils', () => ({
  fetchWallet: jest.fn(async () => ({
    seed: 'deterministic test material',
  })),
}));

test('Tests that a SOL send retries the same signed transaction when preflight cannot find its blockhash.', async () => {
  const calls: { method: string; params: unknown[] }[] = [];
  let sends = 0;
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: jest.fn(async (_url: RequestInfo | URL, options?: RequestInit) => {
    const request = JSON.parse(String(options?.body)) as { method: string; params: unknown[] };
    calls.push(request);
    if (request.method === 'sendTransaction') sends++;
    const response = request.method === 'getGenesisHash'
      ? { result: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d' }
      : request.method === 'getLatestBlockhash'
        ? { result: { value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 100 } } }
        : sends === 1
          ? { error: { code: -32002, message: 'Transaction simulation failed', data: { err: 'BlockhashNotFound' } } }
          : { result: 'sent-signature' };
    return { ok: true, json: async () => response };
  }) });

  const owner = await solanaReceiveAddress();
  await expect(sendSolana('mainnet', 'SOL', 'Vote111111111111111111111111111111111111111', '0.02', owner))
    .resolves.toBe('sent-signature');

  const broadcasts = calls.filter(call => call.method === 'sendTransaction');
  expect(broadcasts).toHaveLength(2);
  expect(broadcasts[0].params).toEqual(broadcasts[1].params);
  expect(calls.find(call => call.method === 'getLatestBlockhash')?.params).toEqual([{ commitment: 'finalized' }]);
  expect(broadcasts[0].params[1]).toEqual({ encoding: 'base64', skipPreflight: false, preflightCommitment: 'finalized' });
});
