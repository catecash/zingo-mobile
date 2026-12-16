import 'react-native';
import type { AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { ChainNameEnum } from '@app/AppState';
import { checkSellerReadiness, type SellerReadiness } from '@app/services/cate20SellerReadiness';
import { clearSellerIntent, loadSellerIntent, reconcileSellerOffer, type SellerIntent } from '@app/services/cate20SellerStore';
import { useSellerMonitor } from '@screens/Send/components/useSellerMonitor';

jest.mock('@app/services/cate20SellerReadiness', () => ({ checkSellerReadiness: jest.fn() }));
jest.mock('@app/services/cate20SellerStore', () => ({
  clearSellerIntent: jest.fn(), loadSellerIntent: jest.fn(), reconcileSellerOffer: jest.fn(),
}));

const chain = ChainNameEnum.catecashDevnetChainName;
const sale: SellerIntent = {
  seller: 'seller', txid: 'ab'.repeat(32), ticker: 'CAT', amount: '1', priceCatemoto: '1000',
  expiryHeight: 200, nonce: '3', anchorCatemoto: '2000', uncertain: true,
};
const ready: SellerReadiness = { kind: 'ready', confirmations: 2, tip: 100 };
const load = jest.mocked(loadSellerIntent);
const clear = jest.mocked(clearSellerIntent);
const check = jest.mocked(checkSellerReadiness);
const reconcile = jest.mocked(reconcileSellerOffer);
const offer = { ...sale, uncertain: false, offerId: sale.txid, offerHash: '12'.repeat(32) };
const { AppState }: typeof import('react-native') = require('react-native');
const initial = AppState.currentState;
let change: (next: AppStateStatus) => void;

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    if (event === 'change') change = listener;
    return { remove: jest.fn() };
  });
  load.mockResolvedValue(sale);
  check.mockResolvedValue(ready);
});

afterEach(() => {
  AppState.currentState = initial;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function mount() {
  return renderHook(({ wallet, tip }: { wallet: string; tip: number }) => useSellerMonitor(wallet, chain, tip),
    { initialProps: { wallet: 'wallet-a', tip: 100 } });
}

async function advance(ms = 0) {
  await act(async () => { jest.advanceTimersByTime(ms); });
}

test('Tests that an uncertain broadcast recovers on restart and loses readiness after a reorg.', async () => {
  check.mockResolvedValueOnce(ready).mockResolvedValueOnce({ kind: 'pending' });
  const { result } = mount();
  await advance();
  expect(load).toHaveBeenCalledWith(chain, 'wallet-a');
  expect(check).toHaveBeenCalledWith(chain, sale, 100, expect.anything());
  expect(result.current.status).toEqual(ready);
  await advance(10_000);
  expect(result.current.status).toEqual({ kind: 'pending' });
});

test('Tests that a pending request finishes before foreground polling resumes.', async () => {
  let finish!: (status: SellerReadiness) => void;
  check.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue({ kind: 'pending' });
  const { result, unmount } = mount();
  await advance();
  const signal = check.mock.calls[0][3];
  await advance(30_000);
  act(() => change('background'));
  expect(signal?.aborted).toBe(true);
  act(() => change('active'));
  expect(check).toHaveBeenCalledTimes(1);
  await act(async () => { finish(ready); });
  expect(check).toHaveBeenCalledTimes(2);
  expect(result.current.status).toEqual({ kind: 'pending' });
  unmount();
  await advance(30_000);
  expect(check).toHaveBeenCalledTimes(2);
});

test('Tests that an inactive app checks the restored sale when it enters the foreground.', async () => {
  AppState.currentState = 'inactive';
  const { result } = mount();
  await advance(30_000);
  expect(check).not.toHaveBeenCalled();
  await act(async () => { change('active'); });
  expect(result.current.status).toEqual(ready);
  act(() => change('background'));
  expect(result.current.status).toBeUndefined();
  await advance(30_000);
  expect(check).toHaveBeenCalledTimes(1);
});

test('Tests that switching wallets discards the previous wallet’s late lookup.', async () => {
  let finish!: (status: SellerReadiness) => void;
  check.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  load.mockResolvedValueOnce(sale).mockResolvedValueOnce(undefined);
  const { result, rerender } = mount();
  await advance();
  const oldTrack = result.current.track;
  rerender({ wallet: 'wallet-b', tip: 100 });
  await act(async () => { finish(ready); oldTrack(sale); });
  expect(result.current.sale).toBeUndefined();
  expect(result.current.status).toBeUndefined();
  expect(result.current.loading).toBe(false);
  expect(load).toHaveBeenLastCalledWith(chain, 'wallet-b');
});

test('Tests that the persisted sale loads on retry when storage recovers.', async () => {
  load.mockRejectedValueOnce(new Error('unavailable'));
  const { result } = mount();
  await advance();
  expect(result.current.storageError).toBe(true);
  expect(check).not.toHaveBeenCalled();
  await act(async () => { result.current.reload(); });
  expect(result.current.storageError).toBe(false);
  expect(result.current.status).toEqual(ready);
});

test('Tests that tracking a new submission supersedes a late storage read.', async () => {
  let finish!: (intent: SellerIntent | undefined) => void;
  load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const { result } = mount();
  await act(async () => { result.current.track(sale); finish(undefined); });
  expect(result.current.sale).toEqual(sale);
  await act(async () => { await result.current.clear(); });
  expect(clear).toHaveBeenCalledWith(chain, 'wallet-a', sale);
  expect(result.current.sale).toBeUndefined();
  await advance(30_000);
  expect(check).toHaveBeenCalledTimes(1);
});

test('Tests that a refresh revokes readiness until the relay responds.', async () => {
  const { result } = mount();
  await advance();
  expect(result.current.status).toEqual(ready);
  check.mockRejectedValueOnce(new Error('offline'));
  act(() => result.current.refresh());
  expect(result.current.status).toBeUndefined();
  await advance();
  expect(result.current.status).toEqual({ kind: 'error', code: 'dex_unavailable' });
  await advance(10_000);
  expect(result.current.status).toEqual(ready);
});

test('Tests that a pending publication recovers on the next read after a restart.', async () => {
  const pending = { ...offer, publicationPending: true } as const;
  const listed = { ...offer, listed: true } as const;
  load.mockResolvedValue(pending);
  reconcile.mockResolvedValueOnce(pending).mockResolvedValueOnce(listed);
  check.mockResolvedValueOnce({ kind: 'submitting' }).mockResolvedValue({ kind: 'open', tip: 100, confirmations: 2 });
  const { result } = mount();
  await advance();
  expect(result.current.status?.kind).toBe('submitting');
  expect(reconcile).toHaveBeenCalledWith(chain, 'wallet-a', pending, expect.anything());
  await advance(10_000);
  expect(result.current.sale).toEqual(listed);
  expect(result.current.status?.kind).toBe('open');
  await advance(10_000);
  expect(reconcile).toHaveBeenCalledTimes(2);
});

test('Tests that an unsigned DEX entry requires fresh readiness after a pending publication.', async () => {
  load.mockResolvedValue({ ...offer, publicationPending: true });
  const unsigned = { ...sale, uncertain: false };
  reconcile.mockResolvedValueOnce(unsigned);
  check.mockResolvedValueOnce({ kind: 'pending' });
  const { result } = mount();
  await advance();
  expect(result.current.sale).toEqual(unsigned);
  expect(result.current.status).toEqual({ kind: 'pending' });
  expect(check).toHaveBeenCalledWith(chain, unsigned, 100, expect.anything());
  await advance(10_000);
  expect(result.current.status).toEqual(ready);
  expect(reconcile).toHaveBeenCalledTimes(1);
});

test('Tests that a spent offer stops polling after the DEX reports failure.', async () => {
  load.mockResolvedValue({ ...offer, listed: true });
  check.mockResolvedValueOnce({ kind: 'broadcast', fillTxid: 'de'.repeat(32) })
    .mockResolvedValueOnce({ kind: 'failed', code: 'spent' });
  const { result } = mount();
  await advance();
  expect(result.current.status?.kind).toBe('broadcast');
  await advance(10_000);
  expect(result.current.status).toEqual({ kind: 'failed', code: 'spent' });
  await advance(30_000);
  expect(check).toHaveBeenCalledTimes(2);
});

test('Tests that the wallet tip ends monitoring at the expiry height.', async () => {
  const { result, rerender } = mount();
  await advance();
  check.mockResolvedValue({ kind: 'expired' });
  rerender({ wallet: 'wallet-a', tip: sale.expiryHeight });
  expect(result.current.status).toBeUndefined();
  await advance();
  expect(result.current.status).toEqual({ kind: 'expired' });
  await advance(30_000);
  expect(check).toHaveBeenCalledTimes(2);
});

test('Tests that a recorded fill stops polling across foreground and height changes.', async () => {
  check.mockResolvedValue({ kind: 'filled', fillTxid: 'cd'.repeat(32) });
  load.mockResolvedValue({ ...sale, expiryHeight: 99 });
  const { result, rerender } = mount();
  await advance();
  act(() => change('background'));
  act(() => change('active'));
  rerender({ wallet: 'wallet-a', tip: 101 });
  await advance(30_000);
  expect(result.current.status?.kind).toBe('filled');
  expect(check).toHaveBeenCalledTimes(1);
});
