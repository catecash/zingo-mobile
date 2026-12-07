jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: { cate20DexSignOffer: jest.fn(), cate20DexCompleteFill: jest.fn(),
    cate20DexCompleteFillWithFee: jest.fn() },
}));
jest.mock('@app/services/SettingsFileImpl', () => ({
  __esModule: true,
  default: { readSettings: jest.fn() },
}));
jest.mock('@app/services/cate20', () => ({ parseCate20Intent: jest.fn() }));
jest.mock('@app/services/cate20Dex', () => ({
  cate20DexIntentReady: jest.fn(),
  cate20DexFullSignedOffer: jest.fn(),
  cate20DexPublishedOffer: jest.fn(),
  cate20DexBroadcastFill: jest.fn(),
  parseCate20DexSignedOffer: jest.fn(),
  parseCate20DexCompletedFill: jest.fn(),
}));
jest.mock('@app/walletBackend/utils/syncBracket', () => ({
  withSyncStopped: (run: () => Promise<unknown>) => run(),
}));

import { ChainNameEnum } from '@app/AppState';
import RPCModule from '@app/RPCModule';
import SettingsFileImpl from '@app/services/SettingsFileImpl';
import { parseCate20Intent } from '@app/services/cate20';
import { cate20DexBroadcastFill, cate20DexFullSignedOffer, cate20DexIntentReady,
  cate20DexPublishedOffer, parseCate20DexCompletedFill,
  parseCate20DexSignedOffer } from '@app/services/cate20Dex';
import { TransactionService } from '@app/walletBackend/modules/TransactionService';

const nativeSign = RPCModule.cate20DexSignOffer as jest.Mock;
const nativeFill = RPCModule.cate20DexCompleteFill as jest.Mock;
const nativeFillWithFee = RPCModule.cate20DexCompleteFillWithFee as jest.Mock;
const readSettings = SettingsFileImpl.readSettings as jest.Mock;
const ready = cate20DexIntentReady as jest.Mock;
const fullOffer = cate20DexFullSignedOffer as jest.Mock;
const published = cate20DexPublishedOffer as jest.Mock;
const broadcast = cate20DexBroadcastFill as jest.Mock;
const parseIntent = parseCate20Intent as jest.Mock;
const parseOffer = parseCate20DexSignedOffer as jest.Mock;
const parseFill = parseCate20DexCompletedFill as jest.Mock;
const chain = ChainNameEnum.catecashDevnetChainName;
const id = 'ab'.repeat(32);
const args = { chain, source: 'seller', id };
const rawReady = { txid: id, status: 'accepted', priceCatemoto: '1000' };
const accepted = { txid: id, status: 'accepted' };
const offer = { intent_txid: Array(32).fill(0xab), seller: [] };
const buyer = { txid: Array(32).fill(1), vout: 0 };

function service() {
  const sync = { clearTimers: jest.fn(), configure: jest.fn() };
  return { backend: new TransactionService({ keepAwake: jest.fn() } as never, sync as never), sync };
}

beforeEach(() => {
  jest.resetAllMocks();
  readSettings.mockResolvedValue({});
  ready.mockResolvedValue({ httpStatus: 200, body: rawReady });
  parseIntent.mockReturnValue(accepted);
  fullOffer.mockResolvedValue({ kind: 'signedOffer', data: { intent: accepted, offer } });
});

it('uses the saved custom fee through the native call', async () => {
  readSettings.mockResolvedValue({ dexTradeFeeCatemoto: '10000' });
  nativeFillWithFee.mockResolvedValue(JSON.stringify({ buyer, rawHex: 'aabb' }));
  parseFill.mockReturnValue({ buyer, rawHex: 'aabb' });
  broadcast.mockResolvedValue({ kind: 'fillBroadcast', data: { id } });
  await service().backend.completeCate20DexFill(args);
  expect(nativeFillWithFee).toHaveBeenCalledWith('seller', JSON.stringify(rawReady),
    JSON.stringify(offer), '10000');
  expect(nativeFill).not.toHaveBeenCalled();
});

it('signs the original accepted intent JSON and submits the native offer', async () => {
  const signed = JSON.stringify(offer);
  nativeSign.mockResolvedValue(signed);
  parseOffer.mockReturnValue(offer);
  const result = { kind: 'publishedOffer', data: { id } };
  published.mockResolvedValue(result);
  const { backend, sync } = service();

  await expect(backend.signCate20DexOffer(args)).resolves.toEqual(result);
  expect(nativeSign).toHaveBeenCalledWith('seller', JSON.stringify(rawReady));
  expect(parseOffer).toHaveBeenCalledWith(offer, accepted);
  expect(published).toHaveBeenCalledWith(chain, offer);
  expect(sync.configure).toHaveBeenCalledTimes(1);
});

it('passes the signed offer unchanged and submits buyer plus rawHex', async () => {
  nativeFill.mockResolvedValue(JSON.stringify({ buyer, rawHex: 'aabb' }));
  parseFill.mockReturnValue({ buyer, rawHex: 'aabb' });
  const result = { kind: 'fillBroadcast', data: { id } };
  broadcast.mockResolvedValue(result);
  const { backend } = service();

  await expect(backend.completeCate20DexFill({ ...args, source: 'buyer' })).resolves.toEqual(result);
  expect(nativeFill).toHaveBeenCalledWith('buyer', JSON.stringify(rawReady), JSON.stringify(offer));
  expect(broadcast).toHaveBeenCalledWith(chain, id, buyer, 'aabb');
});

it('returns native codes and does not submit a rejected offer', async () => {
  nativeSign.mockRejectedValue(Object.assign(new Error('spent'), { code: 'DexSpentInput' }));
  await expect(service().backend.signCate20DexOffer(args)).resolves.toEqual({
    kind: 'error', code: 'DexSpentInput',
  });
  expect(published).not.toHaveBeenCalled();
});

it.each([
  ['DexIntentExpired', 'expired intent'],
  ['DexStaleChain', 'stale relay view'],
  ['DexSpentInput', 'spent input'],
  ['DexInvalidTerms', 'altered signed offer'],
  ['DexInsufficientFunds', 'insufficient buyer funds'],
])('preserves %s from buyer completion and skips DEX submission', async (code, message) => {
  nativeFill.mockRejectedValue(Object.assign(new Error(message), { code }));
  await expect(service().backend.completeCate20DexFill(args)).resolves.toEqual({
    kind: 'error', code,
  });
  expect(broadcast).not.toHaveBeenCalled();
});

it('rejects invalid native fill data before DEX submission', async () => {
  nativeFill.mockResolvedValue('{}');
  parseFill.mockReturnValue(undefined);
  await expect(service().backend.completeCate20DexFill(args)).resolves.toEqual({
    kind: 'error', code: 'invalid_native_response',
  });
  expect(broadcast).not.toHaveBeenCalled();
});

it('returns the DEX rejection code after a valid native fill', async () => {
  nativeFill.mockResolvedValue(JSON.stringify({ buyer, rawHex: 'aabb' }));
  parseFill.mockReturnValue({ buyer, rawHex: 'aabb' });
  broadcast.mockResolvedValue({ kind: 'error', code: 'request_rejected', errorKey: 'cate20-dex.request-rejected' });
  await expect(service().backend.completeCate20DexFill(args)).resolves.toEqual({
    kind: 'error', code: 'request_rejected', errorKey: 'cate20-dex.request-rejected',
  });
});

it('does not sign an unaccepted intent', async () => {
  parseIntent.mockReturnValue({ ...accepted, status: 'expired' });
  await expect(service().backend.signCate20DexOffer(args)).resolves.toEqual({
    kind: 'error', code: 'invalid_response', errorKey: 'cate20-dex.invalid-response',
  });
  expect(nativeSign).not.toHaveBeenCalled();
});
