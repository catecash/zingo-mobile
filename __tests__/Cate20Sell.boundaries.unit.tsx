import 'react-native';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AddressKindEnum, ChainNameEnum, TransparentAddressClass } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts } from '@app/services/cate20';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import Cate20Sell from '@screens/Send/components/Cate20Sell';

jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'),
  cate20Accounts: jest.fn(),
}));

const seller = new TransparentAddressClass(0, 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v',
  AddressKindEnum.t, RPCAddressScopeEnum.external);
const account = (tip: number) => ({
  network: 'devnet', address: seller.address, tip, scannedHeight: tip, nextNonce: '2',
  tokens: [{ ticker: 'CAT', amount: '100', decimals: 0 }],
});
const accounts = jest.mocked(cate20Accounts);
const preview = jest.fn();
const reviewId = 'cate20.dex.sell.review';
const expiryId = 'cate20.dex.sell.expiry';
const priceId = 'cate20.dex.sell.price';

beforeEach(() => {
  accounts.mockReset();
  preview.mockReset().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code: 'insufficient_funds' } });
});

const screen = (latestBlock: number) => <ContextAppLoadedProvider value={{
  ...defaultAppContextLoaded,
  info: { ...defaultAppContextLoaded.info, latestBlock },
  walletId: 'seller', walletChainName: ChainNameEnum.catecashDevnetChainName,
  addresses: [seller], translate: (key: string) => key, previewCate20DexIntent: preview,
}}><Cate20Sell initialTicker="CAT" onClose={jest.fn()} /></ContextAppLoadedProvider>;

async function form(tip = 100) {
  accounts.mockResolvedValue([account(tip)]);
  const view = render(screen(tip));
  fireEvent.changeText(await view.findByTestId('cate20.dex.sell.amount'), '1');
  fireEvent.changeText(view.getByTestId(priceId), '1');
  return view;
}

function expectBlocked(view: ReturnType<typeof render>) {
  const button = view.getByTestId(reviewId);
  expect(button.props.accessibilityState.disabled).toBe(true);
  fireEvent.press(button);
  expect(preview).not.toHaveBeenCalled();
}

test.each([
  ['1', '101'],
  ['18446744073709551615', '4294967295'],
])('Tests that the wallet receives the exact price %s when expiry is %s.', async (price, expiry) => {
  const view = await form();
  fireEvent.changeText(view.getByTestId(priceId), price);
  fireEvent.changeText(view.getByTestId(expiryId), expiry);
  fireEvent.press(view.getByTestId(reviewId));
  await waitFor(() => expect(preview).toHaveBeenCalledWith(expect.objectContaining({
    priceCatemoto: price, expiryHeight: Number(expiry),
  })));
});

test.each(['', '-1', '1.5', '1e5', '+1', '10x', '0', '18446744073709551616'])(
  'Tests that Review blocks signing when the price is "%s".', async price => {
    const view = await form();
    fireEvent.changeText(view.getByTestId(priceId), price);
    expect(view.getByText('cate20-dex-sell.price-invalid')).toBeTruthy();
    expectBlocked(view);
  },
);

test.each(['', '99', '100', '101.5', '1e3', '-3', '4294967296'])(
  'Tests that Review blocks signing when the expiry is "%s".', async expiry => {
    const view = await form();
    fireEvent.changeText(view.getByTestId(expiryId), expiry);
    expect(view.getByTestId(expiryId).props.value).toBe(expiry);
    expect(view.getByText('cate20-dex-sell.expiry-invalid')).toBeTruthy();
    expectBlocked(view);
  },
);

test('Tests that the default expiry follows the wallet when the relay falls behind.', async () => {
  const view = await form();
  expect(view.getByTestId(expiryId).props.value).toBe('200');
  view.rerender(screen(105));
  expect(view.getByTestId(expiryId).props.value).toBe('205');
  expect(view.getByText('cate20-dex-sell.relay-stale')).toBeTruthy();
  expectBlocked(view);
});

test('Tests that refreshing a caught-up relay restores Review without signing.', async () => {
  const view = await form();
  view.rerender(screen(105));
  expectBlocked(view);
  accounts.mockResolvedValue([account(105)]);
  fireEvent.press(view.getByTestId('cate20.dex.sell.refresh'));
  await waitFor(() => expect(view.getByTestId(reviewId).props.accessibilityState.disabled).toBe(false));
  expect(view.queryByText('cate20-dex-sell.relay-stale')).toBeNull();
  expect(preview).not.toHaveBeenCalled();
});

test('Tests that the default expiry stops at the maximum height when the tip approaches it.', async () => {
  const view = await form(4294967294);
  expect(view.getByTestId(expiryId).props.value).toBe('4294967295');
  expect(view.getByTestId(reviewId).props.accessibilityState.disabled).toBe(false);
  view.rerender(screen(4294967295));
  expectBlocked(view);
});

test('Tests that Review uses the latest default expiry when the relay tip advances during refresh.', async () => {
  const view = await form();
  accounts.mockResolvedValue([account(110)]);
  fireEvent.press(view.getByTestId(reviewId));
  await waitFor(() => expect(preview).toHaveBeenCalledWith(expect.objectContaining({ expiryHeight: 210 })));
});

test('Tests that signing stops when the refreshed tip reaches the explicit expiry.', async () => {
  const view = await form();
  fireEvent.changeText(view.getByTestId(expiryId), '105');
  accounts.mockResolvedValue([account(105)]);
  fireEvent.press(view.getByTestId(reviewId));
  await waitFor(() => expect(view.getAllByText('cate20-dex-sell.expiry-invalid').length).toBeGreaterThan(0));
  expectBlocked(view);
});

test('Tests that signing stops when the wallet overtakes a pending relay refresh.', async () => {
  const view = await form();
  let finish!: (rows: ReturnType<typeof account>[]) => void;
  accounts.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fireEvent.press(view.getByTestId(reviewId));
  await waitFor(() => expect(accounts).toHaveBeenCalledTimes(2));
  view.rerender(screen(104));
  await act(async () => { finish([account(100)]); });
  expect(view.getAllByText('cate20-dex-sell.relay-stale').length).toBeGreaterThan(0);
  expectBlocked(view);
});
