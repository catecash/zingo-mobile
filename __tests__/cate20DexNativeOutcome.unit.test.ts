jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: { cate20DexBuildIntent: jest.fn() },
}));
jest.mock('@app/services/cate20Dex', () => ({
  cate20DexNextNonce: jest.fn(),
  cate20DexSubmitIntent: jest.fn(),
}));
jest.mock('@app/walletBackend/utils/syncBracket', () => ({
  withSyncStopped: (run: () => Promise<unknown>) => run(),
}));

import { ChainNameEnum } from '@app/AppState';
import RPCModule from '@app/RPCModule';
import { cate20DexNextNonce, cate20DexSubmitIntent } from '@app/services/cate20Dex';
import { TransactionService } from '@app/walletBackend/modules/TransactionService';

const native = RPCModule.cate20DexBuildIntent as jest.Mock;
const nonce = cate20DexNextNonce as jest.Mock;
const submit = cate20DexSubmitIntent as jest.Mock;
const terms = {
  chain: ChainNameEnum.catecashDevnetChainName,
  source: 'seller',
  ticker: 'CAT',
  amount: '1',
  priceCatemoto: '3000',
  expiryHeight: 100,
  anchorCatemoto: '2000',
};

function service(): TransactionService {
  const config = { keepAwake: jest.fn() };
  const sync = { clearTimers: jest.fn(), configure: jest.fn() };
  return new TransactionService(config as never, sync as never);
}

beforeEach(() => {
  jest.resetAllMocks();
  nonce.mockResolvedValue('2');
});

it('returns the native error code when intent signing fails', async () => {
  native.mockRejectedValue(Object.assign(new Error('insufficient funds'), {
    code: 'DexInsufficientFunds',
  }));
  await expect(service().createCate20DexIntent(terms)).resolves.toEqual({
    kind: 'error', code: 'DexInsufficientFunds',
  });
  expect(submit).not.toHaveBeenCalled();
});

it('preserves the DEX broadcast outcome after native signing succeeds', async () => {
  native.mockResolvedValue('abcd');
  submit.mockResolvedValue({ kind: 'error', code: 'broadcast_unknown' });
  await expect(service().createCate20DexIntent(terms)).resolves.toEqual({
    kind: 'error', code: 'broadcast_unknown',
  });
});

it('returns a coded relay stale outcome before native signing', async () => {
  nonce.mockRejectedValue(Object.assign(new Error('relay_stale'), {
    code: 'relay_stale',
  }));
  await expect(service().createCate20DexIntent(terms)).resolves.toEqual({
    kind: 'error', code: 'relay_stale',
  });
  expect(native).not.toHaveBeenCalled();
});
