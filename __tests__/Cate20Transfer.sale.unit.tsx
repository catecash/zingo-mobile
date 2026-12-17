import 'react-native';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AddressKindEnum, ChainNameEnum, TransparentAddressClass } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts, cate20Intent } from '@app/services/cate20';
import { loadSellerIntent, sellerHash } from '@app/services/cate20SellerStore';
import { useResult } from '@app/navigation/results';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import Cate20Transfer from '@screens/Send/components/Cate20Transfer';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: React.EffectCallback) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@app/navigation/results', () => ({ useResult: jest.fn() }));
jest.mock('@app/navigation/navigate', () => ({ openScanner: jest.fn() }));
jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'), cate20Accounts: jest.fn(), cate20Intent: jest.fn(),
}));
jest.mock('@app/services/cate20SellerStore', () => ({
  ...jest.requireActual('@app/services/cate20SellerStore'), loadSellerIntent: jest.fn(),
}));

const { Alert }: typeof import('react-native') = require('react-native');
const devnet = ChainNameEnum.catecashDevnetChainName;
const seller = 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v';
const other = 'yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ';
const addresses = [seller, other].map((address, index) =>
  new TransparentAddressClass(index, address, AddressKindEnum.t, RPCAddressScopeEnum.external));
const sale = { seller, ticker: 'CAT', amount: '500', priceCatemoto: '3000', nonce: '2',
  expiryHeight: 100, txid: 'ab'.repeat(32), anchorCatemoto: '2000', uncertain: false };
const accepted = { ...sale, network: 'devnet', seller: 'f2a9318acea09b42fe65fd1660633397c9ad4517',
  id: sale.txid + ':1', anchorVout: 1, acceptedHeight: 99, scannedHeight: 100, tip: 100,
  scannedHash: 'cd'.repeat(32), confirmations: 2, intentActivationHeight: 50, status: 'accepted' } as const;
const balances = (tip: number) => [seller, other].map(address => ({
  network: 'devnet', address, scannedHeight: tip, tip, nextNonce: '3',
  tokens: ['CAT', 'DOG'].map(ticker => ({ ticker, amount: '1000', decimals: 0 })),
}));
const load = jest.mocked(loadSellerIntent);
const lookup = jest.mocked(cate20Intent);
const accounts = jest.mocked(cate20Accounts);
const send = jest.fn();
const review = 'send.cate20.review';
const warning = 'send.cate20.sale-warning';

beforeEach(() => {
  jest.clearAllMocks();
  load.mockResolvedValue(sale);
  lookup.mockResolvedValue({ kind: 'intent', intent: accepted });
  accounts.mockResolvedValue(balances(100));
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const form = (walletId = 'seller', walletChainName = devnet, owners = addresses) =>
  <ContextAppLoadedProvider value={{ ...defaultAppContextLoaded, addresses: owners, walletId, walletChainName,
    info: { ...defaultAppContextLoaded.info, latestBlock: 100 }, translate: (key: string) => key,
    sendCate20Transfer: send }}>
    <Cate20Transfer initialTicker="CAT" />
  </ContextAppLoadedProvider>;

async function enter(view: ReturnType<typeof render>) {
  fireEvent.changeText(await view.findByTestId('send.cate20.recipient'), 'recipient');
  fireEvent.changeText(view.getByTestId('send.cate20.amount'), '1');
}

test('Tests that an accepted sale warns before a smaller transfer through the expiry block.', async () => {
  const view = render(form());
  await enter(view);
  expect(await view.findByTestId(warning)).toHaveTextContent(/cate20-transfer\.active /);
  expect(view.getByTestId(warning)).toHaveTextContent(/cate20-transfer\.active-title/);
  expect(view.getByTestId(warning)).toHaveTextContent(/cate20-transfer\.expiry 100/);
  expect(view.getByTestId(review)).toBeDisabled();
  fireEvent.press(view.getByTestId(review));
  expect(Alert.alert).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  accounts.mockResolvedValue(balances(101));
  fireEvent.press(view.getByTestId('send.cate20.sale-retry'));
  await waitFor(() => expect(view.getByTestId(review)).toBeEnabled());
  expect(view.queryByTestId(warning)).toBeNull();
});

test.each(['DOG', other])('Tests that switching to %s permits an unrelated transfer.', async choice => {
  const view = render(form());
  await enter(view);
  await view.findByTestId(warning);
  fireEvent.press(view.getByText(choice));
  await waitFor(() => expect(view.getByTestId(review)).toBeEnabled());
  expect(view.queryByTestId(warning)).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(1);
});

test('Tests that a matching filled intent releases the token for transfer.', async () => {
  lookup.mockResolvedValue({ kind: 'intent', intent: { ...accepted, status: 'filled',
    fillTxid: 'de'.repeat(32), buyer: '01'.repeat(20), filledHeight: 100 } });
  const view = render(form());
  await enter(view);
  await waitFor(() => expect(view.getByTestId(review)).toBeEnabled());
  expect(view.queryByTestId(warning)).toBeNull();
});

test('Tests that an unavailable relay leaves a saved sale blocked until the wallet changes.', async () => {
  lookup.mockRejectedValueOnce(new Error('offline'));
  const view = render(form());
  await enter(view);
  expect(await view.findByTestId(warning)).toHaveTextContent(/cate20-transfer\.uncertain/);
  expect(view.getByTestId(review)).toBeDisabled();
  load.mockResolvedValue(undefined);
  view.rerender(form('another-wallet'));
  await waitFor(() => expect(view.getByTestId(review)).toBeEnabled());
  expect(load).toHaveBeenLastCalledWith(devnet, 'another-wallet');
  expect(view.queryByTestId(warning)).toBeNull();
});

test('Tests that a sale created during the confirmation dialog stops signing.', async () => {
  load.mockResolvedValueOnce(undefined);
  const view = render(form());
  await enter(view);
  await waitFor(() => expect(view.getByTestId(review)).toBeEnabled());
  fireEvent.press(view.getByTestId(review));
  const buttons = jest.mocked(Alert.alert).mock.calls[0][2];
  await act(async () => { buttons?.[1].onPress?.(); });
  expect(await view.findByTestId(warning)).toHaveTextContent(/cate20-transfer\.active /);
  expect(send).not.toHaveBeenCalled();
});

test.each([
  [ChainNameEnum.catecashTestnetChainName, 'EMHKsQKxJbucJ4NBdJ9xZ9ZdDayLWutX19e'],
  [ChainNameEnum.catecashMainnetChainName, 'CaWh9Tn12TbdnMSQA6Fc14Zv4A7MkXDdBYV'],
])('Tests that an active %s sale warns before sending the same token.', async (chain, address) => {
  const network = chain === ChainNameEnum.catecashTestnetChainName ? 'testnet' : 'mainnet';
  const owners = [new TransparentAddressClass(0, address, AddressKindEnum.t, RPCAddressScopeEnum.external)];
  load.mockResolvedValue(network === 'mainnet' ? undefined : { ...sale, seller: address });
  lookup.mockResolvedValue({ kind: 'intent', intent: { ...accepted, network,
    seller: sellerHash(address) ?? '' } });
  accounts.mockResolvedValue([{ network, address, scannedHeight: 100, tip: 100, nextNonce: '3',
    tokens: [{ ticker: 'CAT', amount: '1000', decimals: 0 }],
    activeIntents: network === 'mainnet' ? [{ ticker: 'CAT', txid: sale.txid, expiryHeight: 100 }] : undefined }]);
  const view = render(form('seller', chain, owners));
  await enter(view);
  expect(await view.findByTestId(warning)).toHaveTextContent(/cate20-transfer\.active /);
  expect(view.getByTestId(review)).toBeDisabled();
  if (network === 'testnet') {
    expect(load).toHaveBeenCalledWith(chain, 'seller');
    expect(lookup).toHaveBeenCalledWith(chain, sale.txid, expect.anything());
  } else {
    expect(load).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  }
  if (network === 'mainnet') {
    const scanned = jest.mocked(useResult).mock.calls.find(([request]) => request === 'cate20.address')?.[1];
    act(() => scanned?.(address));
    expect(view.getByTestId('send.cate20.recipient')).toHaveProp('value', address);
  }
});

test('Tests that Mainnet send waits when the relay omits active-intent accounting.', async () => {
  const chain = ChainNameEnum.catecashMainnetChainName;
  const address = 'CaWh9Tn12TbdnMSQA6Fc14Zv4A7MkXDdBYV';
  const owners = [new TransparentAddressClass(0, address, AddressKindEnum.t, RPCAddressScopeEnum.external)];
  load.mockResolvedValue(undefined);
  accounts.mockResolvedValue([{ network: 'mainnet', address, scannedHeight: 100, tip: 100,
    nextNonce: '3', tokens: [{ ticker: 'CAT', amount: '1000', decimals: 0 }] }]);
  const view = render(form('seller', chain, owners));
  await enter(view);
  expect(await view.findByTestId(warning)).toHaveTextContent(/cate20-transfer\.uncertain/);
  expect(view.getByTestId(review)).toBeDisabled();
  expect(lookup).not.toHaveBeenCalled();
});

test('Tests that a newly confirmed Mainnet intent stops signing after review.', async () => {
  const chain = ChainNameEnum.catecashMainnetChainName;
  const address = 'CaWh9Tn12TbdnMSQA6Fc14Zv4A7MkXDdBYV';
  const owners = [new TransparentAddressClass(0, address, AddressKindEnum.t, RPCAddressScopeEnum.external)];
  const account = { network: 'mainnet', address, scannedHeight: 100, tip: 100, nextNonce: '3',
    tokens: [{ ticker: 'CAT', amount: '1000', decimals: 0 }], activeIntents: [] };
  load.mockResolvedValue(undefined);
  accounts.mockResolvedValue([account]);
  const view = render(form('seller', chain, owners));
  await enter(view);
  await waitFor(() => expect(view.getByTestId(review)).toBeEnabled());
  fireEvent.press(view.getByTestId(review));
  accounts.mockResolvedValueOnce([{ ...account,
    activeIntents: [{ ticker: 'CAT', txid: sale.txid, expiryHeight: 100 }] }]);
  const buttons = jest.mocked(Alert.alert).mock.calls[0][2];
  await act(async () => { buttons?.[1].onPress?.(); });
  expect(await view.findByTestId(warning)).toHaveTextContent(/cate20-transfer\.active /);
  expect(send).not.toHaveBeenCalled();
});
