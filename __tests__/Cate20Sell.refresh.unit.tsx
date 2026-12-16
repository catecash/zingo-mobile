import 'react-native';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AddressKindEnum, ChainNameEnum, TransparentAddressClass } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts, type Cate20Account } from '@app/services/cate20';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import Cate20Sell from '@screens/Send/components/Cate20Sell';

jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'),
  cate20Accounts: jest.fn(),
}));

const source = 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v';
const alternative = 'yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ';
const token = { ticker: 'CAT', decimals: 8, amount: '100000000' };
const account = {
  network: 'devnet', address: source, scannedHeight: 46800, tip: 46800,
  nextNonce: '2', tokens: [token],
};
const other = { ...account, address: alternative };
const accounts = jest.mocked(cate20Accounts);
const preview = jest.fn();

beforeEach(() => {
  accounts.mockReset();
  preview.mockReset();
});

function seller(walletId: string, addresses: string[]) {
  return <ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded, walletId,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: addresses.map((address, index) =>
      new TransparentAddressClass(index, address, AddressKindEnum.t, RPCAddressScopeEnum.external)),
    translate: (key: string) => key,
    previewCate20DexIntent: preview,
  }}><Cate20Sell initialTicker="CAT" onClose={jest.fn()} /></ContextAppLoadedProvider>;
}

async function review() {
  const view = render(seller('seller-a', [source, alternative]));
  fireEvent.changeText(await view.findByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  const button = view.getByTestId('cate20.dex.sell.review');
  expect(button.props.accessibilityState.disabled).toBe(false);
  fireEvent.press(button);
  await waitFor(() => expect(accounts).toHaveBeenCalledTimes(2));
  return view;
}

test.each<[string, Cate20Account[], string]>([
  ['the address disappears', [other], 'address-unavailable'],
  ['the token disappears', [{ ...account, tokens: [{ ...token, ticker: 'NEW' }] }, other], 'token-unavailable'],
  ['the balance reaches zero', [{ ...account, tokens: [{ ...token, amount: '0' }] }, other], 'token-unavailable'],
  ['the precision changes', [{ ...account, tokens: [{ ...token, decimals: 6 }] }, other], 'decimals-changed'],
  ['the balance falls below the sale amount', [{ ...account, tokens: [{ ...token, amount: '49999999' }] }, other],
    'insufficient-balance'],
])('Tests that review stops when %s during refresh.', async (_, refreshed, error) => {
  accounts.mockResolvedValueOnce([account, other]).mockResolvedValueOnce(refreshed);
  const view = await review();
  await view.findAllByText(`cate20-dex-sell.${error}`);
  const button = view.queryByTestId('cate20.dex.sell.review');
  if (button) expect(button.props.accessibilityState.disabled).toBe(true);
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(preview).not.toHaveBeenCalled();
});

test('Tests that a manual refresh leaves the alternate address unselected when the seller disappears.', async () => {
  accounts.mockResolvedValueOnce([{ ...account, scannedHeight: account.tip - 1 }, other])
    .mockResolvedValueOnce([other]);
  const view = render(seller('seller-a', [source, alternative]));
  fireEvent.changeText(await view.findByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '1');
  fireEvent.press(view.getByTestId('cate20.dex.sell.refresh'));
  await view.findByText('cate20-dex-sell.address-unavailable');
  expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(true);
  fireEvent.press(view.getByTestId(`cate20.dex.sell.address.${alternative}`));
  expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(false);
  expect(preview).not.toHaveBeenCalled();
});

test('Tests that the previous wallet cannot start signing when a refresh finishes after a wallet switch.', async () => {
  let finish!: (accounts: Cate20Account[]) => void;
  const pending = new Promise<Cate20Account[]>(resolve => { finish = resolve; });
  accounts.mockResolvedValueOnce([account, other]).mockReturnValueOnce(pending)
    .mockResolvedValueOnce([{ ...other, tokens: [{ ...token, ticker: 'NEW' }] }]);
  const view = await review();
  expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(true);
  view.rerender(seller('seller-b', [alternative]));
  await view.findByTestId('cate20.dex.sell.token.NEW');
  await act(async () => { finish([account, other]); await pending; });
  expect(view.getByTestId('cate20.dex.sell.token.NEW')).toBeTruthy();
  expect(view.queryByTestId('cate20.dex.sell.token.CAT')).toBeNull();
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(preview).not.toHaveBeenCalled();
});
