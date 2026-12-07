import 'react-native';
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts } from '@app/services/cate20';
import Cate20Sell from '@screens/Send/components/Cate20Sell';

jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'),
  cate20Accounts: jest.fn(),
}));

const source = 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v';
const second = 'yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ';
const empty = 'yP1111111111111111111111111111111111';
const account = {
  network: 'devnet', address: source, scannedHeight: 46800, tip: 46800,
  nextNonce: '2', tokens: [{ ticker: 'IOSDVQ', amount: '100000000', decimals: 8 }],
};
const accounts = cate20Accounts as jest.Mock;

beforeEach(() => {
  accounts.mockReset();
  accounts.mockResolvedValue([account]);
});

test('Tests that the seller sees positive Devnet token balances at wallet-owned addresses.', async () => {
  accounts.mockResolvedValue([
    { ...account, tokens: [...account.tokens, { ticker: 'EMPTY', amount: '0', decimals: 0 }] },
    { ...account, address: second, tokens: [{ ticker: 'IOSDVQ', amount: '250000000', decimals: 8 }] },
    { ...account, address: empty, tokens: [{ ticker: 'IOSDVQ', amount: '0', decimals: 8 }] },
  ]);
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletId: 'seller-a',
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [
      { address: source, addressKind: AddressKindEnum.t },
      { address: second, addressKind: AddressKindEnum.t },
      { address: empty, addressKind: AddressKindEnum.t },
      { address: 'unified', addressKind: AddressKindEnum.u },
    ] as never,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);

  await waitFor(() => expect(view.getByTestId(`cate20.dex.sell.address.${second}`)).toBeTruthy());
  expect(accounts).toHaveBeenCalledWith(ChainNameEnum.catecashDevnetChainName,
    [source, second, empty]);
  expect(view.getByTestId('cate20.dex.sell.token.IOSDVQ')).toBeTruthy();
  expect(view.queryByTestId('cate20.dex.sell.token.EMPTY')).toBeNull();
  expect(view.getByTestId(`cate20.dex.sell.address.${source}`).props.accessibilityLabel)
    .toBe(`${source}, 1 IOSDVQ`);
  expect(view.getByTestId(`cate20.dex.sell.address.${second}`).props.accessibilityLabel)
    .toBe(`${second}, 2.5 IOSDVQ`);
  expect(view.queryByTestId(`cate20.dex.sell.address.${empty}`)).toBeNull();
});

test('Tests that a wallet switch clears the prior seller selection before loading new balances.', async () => {
  accounts.mockResolvedValueOnce([account]).mockResolvedValueOnce([
    { ...account, address: second, tokens: [{ ticker: 'NEW', amount: '3', decimals: 0 }] },
  ]);
  const show = (walletId: string, address: string) =>
    <ContextAppLoadedProvider value={{
      ...defaultAppContextLoaded,
      walletId,
      walletChainName: ChainNameEnum.catecashDevnetChainName,
      addresses: [{ address, addressKind: AddressKindEnum.t }] as never,
      translate: (key: string) => key,
    }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>;
  const view = render(show('seller-a', source));
  await waitFor(() => expect(view.getByTestId(`cate20.dex.sell.address.${source}`)).toBeTruthy());
  view.rerender(show('seller-b', second));
  expect(view.queryByTestId(`cate20.dex.sell.address.${source}`)).toBeNull();
  await waitFor(() => expect(view.getByTestId(`cate20.dex.sell.address.${second}`)).toBeTruthy());
  expect(view.queryByTestId('cate20.dex.sell.token.IOSDVQ')).toBeNull();
  expect(view.getByTestId('cate20.dex.sell.token.NEW')).toBeTruthy();
});

test('Tests that empty and unavailable relay balances have separate seller states.', async () => {
  accounts.mockResolvedValueOnce([{ ...account, tokens: [] }])
    .mockRejectedValueOnce(new Error('relay unavailable'));
  const show = (walletId: string) => <ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletId,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>;
  const view = render(show('seller-a'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.empty')).toBeTruthy());
  view.rerender(show('seller-b'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.error')).toBeTruthy());
  expect(view.queryByTestId('cate20.dex.sell.review')).toBeNull();
});

test.each([
  ['amount', '0.000000001', 'amount-invalid'],
  ['amount', '2', 'amount-invalid'],
  ['price', '0', 'price-invalid'],
  ['price', '18446744073709551616', 'price-invalid'],
  ['expiry', '46800', 'expiry-invalid'],
  ['expiry', '1e5', 'expiry-invalid'],
  ['expiry', '4294967296', 'expiry-invalid'],
] as const)('Tests that invalid %s input %s shows its field error.', async (field, input, error) => {
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId(`cate20.dex.sell.${field}`)).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), field === 'amount' ? input : '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), field === 'price' ? input : '5000');
  if (field === 'expiry') fireEvent.changeText(view.getByTestId('cate20.dex.sell.expiry'), input);
  expect(view.getByText(`cate20-dex-sell.${error}`)).toBeTruthy();
  expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(true);
});

test('Tests that stale relay data and a view-only wallet prevent seller review.', async () => {
  accounts.mockResolvedValue([{ ...account, scannedHeight: 46799 }]);
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    readOnly: true,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  expect(view.getByText('cate20-dex-sell.relay-stale')).toBeTruthy();
  expect(view.getByText('cate20-dex-sell.read-only')).toBeTruthy();
  expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(true);
});

test('Tests that a balance change during review keeps the seller on the form.', async () => {
  accounts.mockResolvedValueOnce([account]).mockResolvedValueOnce([
    { ...account, tokens: [{ ticker: 'IOSDVQ', amount: '10000000', decimals: 8 }] },
  ]);
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.review-error'))
    .toHaveTextContent('cate20-dex-sell.balance-changed'));
  expect(accounts).toHaveBeenCalledTimes(2);
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
});

test('Tests that token and address selection uses the chosen address balance.', async () => {
  accounts.mockResolvedValue([
    { ...account, tokens: [...account.tokens, { ticker: 'NEW', amount: '2', decimals: 0 }] },
    { ...account, address: second, tokens: [{ ticker: 'NEW', amount: '5', decimals: 0 }] },
  ]);
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [source, second].map(address =>
      ({ address, addressKind: AddressKindEnum.t })) as never,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.token.NEW')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.sell.token.NEW'));
  expect(view.getByTestId(`cate20.dex.sell.address.${source}`).props.accessibilityLabel)
    .toBe(`${source}, 2 NEW`);
  fireEvent.press(view.getByTestId(`cate20.dex.sell.address.${second}`));
  expect(view.getByTestId('cate20.dex.sell.amount').props.value).toBe('');
  expect(view.getByText('cate20-dex-sell.available: 5')).toBeTruthy();
});

test('Tests that a relay lag found during review blocks the seller preview.', async () => {
  accounts.mockResolvedValueOnce([account]).mockResolvedValueOnce([
    { ...account, scannedHeight: 46799 },
  ]);
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    translate: (key: string) => key,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.review-error'))
    .toHaveTextContent('cate20-dex-sell.relay-stale'));
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
});

test('Tests that the reviewed anchor reaches native intent submission when the seller edits it.', async () => {
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'submitted', txid: 'a'.repeat(64) } });
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    translate: (key: string) => key,
    createCate20DexIntent: submit,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);

  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.anchor')).toBeTruthy());
  expect(view.getByTestId('cate20.dex.sell.anchor').props.value).toBe('2000');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.anchor'), '3000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));

  await waitFor(() => expect(submit).toHaveBeenCalledWith({
    chain: ChainNameEnum.catecashDevnetChainName,
    source, ticker: 'IOSDVQ', amount: '50000000', priceCatemoto: '5000',
    expiryHeight: 46900, anchorCatemoto: '3000',
  }));
  await waitFor(() => expect(view.getByText('a'.repeat(64))).toBeTruthy());
});

test.each([
  ['DexInvalidTerms', 'cate20-dex.invalid-terms'],
  ['DexStaleChain', 'cate20-dex.relay-stale'],
  ['DexIntentMissing', 'cate20-intent.not-found'],
  ['DexIntentExpired', 'cate20-dex.intent-expired'],
  ['DexSpentInput', 'cate20-dex.spent-input'],
  ['DexInvalidSignature', 'cate20-dex.invalid-signature'],
  ['DexInsufficientFunds', 'cate20-dex.insufficient-funds'],
  ['Unknown', 'cate20-dex.request-rejected'],
] as const)('Tests that %s displays its translated key when native intent submission fails.', async (code, key) => {
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code } });
  const view = render(<ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded,
    walletChainName: ChainNameEnum.catecashDevnetChainName,
    addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
    translate: (name: string) => `translated:${name}`,
    createCate20DexIntent: submit,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);

  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.submit')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));

  await waitFor(() => expect(view.getByTestId('cate20.dex.trade.error')).toHaveTextContent(`translated:${key}`));
});
