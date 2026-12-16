import 'react-native';
import type { AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { ChainNameEnum } from '@app/AppState';
import { checkBuyerStatus, type BuyerStatus } from '@app/services/cate20BuyerStatus';
import { clearBuyerFill, loadBuyerFill } from '@app/services/cate20BuyerStore';
import { useBuyerMonitor } from '@screens/Send/components/useBuyerMonitor';

jest.mock('@app/services/cate20BuyerStatus', () => ({ checkBuyerStatus: jest.fn() }));
jest.mock('@app/services/cate20BuyerStore', () => ({ clearBuyerFill: jest.fn(), loadBuyerFill: jest.fn() }));

const chain = ChainNameEnum.catecashDevnetChainName;
const fill = {
  id: 'ab'.repeat(32), txid: 'cd'.repeat(32), seller: '12'.repeat(20), buyer: '34'.repeat(20),
  ticker: 'CAT', amount: '1', priceCatemoto: '1000', expiryHeight: 200, nonce: '2', uncertain: true,
};
const check = jest.mocked(checkBuyerStatus);
const load = jest.mocked(loadBuyerFill);
const { AppState }: typeof import('react-native') = require('react-native');
const initial = AppState.currentState;
let change: (state: AppStateStatus) => void;

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    if (event === 'change') change = listener;
    return { remove: jest.fn() };
  });
  load.mockResolvedValue(fill);
  check.mockResolvedValue({ kind: 'broadcast', confirmations: 0 });
});

afterEach(() => {
  AppState.currentState = initial;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function mount() {
  return renderHook(({ wallet, tip }: { wallet: string; tip: number }) => useBuyerMonitor(wallet, chain, tip),
    { initialProps: { wallet: 'buyer-a', tip: 100 } });
}

async function advance(ms = 0) {
  await act(async () => { jest.advanceTimersByTime(ms); });
}

test('Tests that a new tip rechecks completion after a restart and revokes it after a reorg.', async () => {
  check.mockResolvedValueOnce({ kind: 'complete', confirmations: 1 });
  const { result, rerender } = mount();
  await advance();
  expect(result.current.status?.kind).toBe('complete');
  await advance(20_000);
  expect(check).toHaveBeenCalledTimes(1);
  rerender({ wallet: 'buyer-a', tip: 99 });
  await advance();
  expect(result.current.status?.kind).toBe('broadcast');
  await act(async () => { await result.current.clear(); });
  expect(clearBuyerFill).not.toHaveBeenCalled();
});

test('Tests that a wallet switch discards the previous pending response.', async () => {
  let finish!: (status: BuyerStatus) => void;
  check.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  load.mockResolvedValueOnce(fill).mockResolvedValueOnce(undefined);
  const { result, rerender } = mount();
  await advance();
  const track = result.current.track;
  rerender({ wallet: 'buyer-b', tip: 100 });
  expect(check.mock.calls[0][3]?.aborted).toBe(true);
  await act(async () => { finish({ kind: 'complete', confirmations: 1 }); track(fill); });
  expect(result.current.fill).toBeUndefined();
  expect(result.current.status).toBeUndefined();
});

test('Tests that only the active app polls the pending transaction.', async () => {
  const { result, unmount } = mount();
  await advance();
  await advance(10_000);
  expect(check).toHaveBeenCalledTimes(2);
  act(() => change('background'));
  await advance(30_000);
  expect(result.current.status).toBeUndefined();
  expect(check).toHaveBeenCalledTimes(2);
  await act(async () => { change('active'); });
  expect(check).toHaveBeenCalledTimes(3);
  unmount();
  await advance(20_000);
  expect(check).toHaveBeenCalledTimes(3);
});

test('Tests that storage failure blocks recovery until the buyer record can be read.', async () => {
  load.mockRejectedValueOnce(new Error('unavailable'));
  const { result } = mount();
  await advance();
  expect(result.current.storageError).toBe(true);
  expect(check).not.toHaveBeenCalled();
  await act(async () => { result.current.reload(); });
  expect(result.current.fill).toEqual(fill);
  expect(check).toHaveBeenCalledTimes(1);
});
