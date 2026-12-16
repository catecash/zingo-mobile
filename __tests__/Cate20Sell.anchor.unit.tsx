import 'react-native';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts } from '@app/services/cate20';
import Cate20Sell from '@screens/Send/components/Cate20Sell';
import RPCModule from '@app/RPCModule';
import { TransactionService } from '@app/walletBackend/modules/TransactionService';

jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: { cate20DexIntentTxid: jest.fn(), cate20DexPreviewIntent: jest.fn(), cate20DexBuildIntent: jest.fn(), cate20DexValidateIntent: jest.fn() },
}));

jest.mock('@app/services/cate20SellerReadiness', () => ({
  checkSellerReadiness: async () => ({ kind: 'pending' }),
}));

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
  (RPCModule.cate20DexIntentTxid as jest.Mock).mockResolvedValue('a'.repeat(64));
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
  ['amount', '2', 'insufficient-balance'],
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
    .toHaveTextContent('cate20-dex-sell.insufficient-balance'));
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

const signed = {
  seller: source, ticker: 'IOSDVQ', amount: '50000000', nonce: '9007199254740993',
  priceCatemoto: '5000', expiryHeight: 46900, anchorCatemoto: '2000', anchorVout: 1,
  feeCatemoto: '1001', requiredCatemoto: '3001', fundingTxid: 'bc'.repeat(32),
  fundingVout: 7, fundingCatemoto: '9007199254740993', changeCatemoto: '9007199254737992',
  rawHex: 'abcd',
};
const reviewed = (preview = signed) => ({ kind: 'sent', receipt: { kind: 'preview', preview } });
const sell = (preview: jest.Mock, submit: jest.Mock, walletId = 'seller-a',
  walletChainName = ChainNameEnum.catecashDevnetChainName, address = source) =>
  <ContextAppLoadedProvider value={{
    ...defaultAppContextLoaded, walletId, walletChainName,
    addresses: [{ address, addressKind: AddressKindEnum.t }] as never,
    translate: (key: string) => key,
    previewCate20DexIntent: preview, createCate20DexIntent: submit,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} /></ContextAppLoadedProvider>;

async function startReview(view: ReturnType<typeof render>, amount = '0.5', price = '5000') {
  fireEvent.changeText(await view.findByTestId('cate20.dex.sell.amount'), amount);
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), price);
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
}

test('A changed native fee replaces the review before any POST and submits only the replacement', async () => {
  const wallet = new TransactionService({
    server: { chainName: ChainNameEnum.catecashDevnetChainName }, readOnly: false,
    sellerWallet: () => ({ id: 'seller-a', tip: account.tip }),
  } as never, {} as never);
  const first = { ...signed, nonce: account.nextNonce };
  const secondPreview = { ...first, rawHex: 'beef', feeCatemoto: '1002',
    requiredCatemoto: '3002', changeCatemoto: '9007199254737991' };
  const native = RPCModule.cate20DexPreviewIntent as jest.Mock;
  native.mockResolvedValueOnce(JSON.stringify({ kind: 'preview', preview: first }))
    .mockResolvedValueOnce(JSON.stringify({ kind: 'preview', preview: secondPreview }));
  const validate = RPCModule.cate20DexValidateIntent as jest.Mock;
  validate.mockResolvedValueOnce('fee_changed').mockResolvedValueOnce('valid');
  const http = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
    JSON.stringify({ error: 'node_rejected' }), { status: 400 },
  ));
  try {
    const preview = jest.fn(async args => ({ kind: 'sent', receipt: await wallet.previewCate20DexIntent(args) }));
    const submit = jest.fn(async (args, saved) => ({
      kind: 'sent', receipt: await wallet.createCate20DexIntent(args, saved),
    }));
    const view = render(sell(preview, submit));
    await startReview(view);
    fireEvent.press(await view.findByTestId('cate20.dex.sell.submit'));
    await view.findByTestId('cate20.dex.sell.changed');
    expect(http).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledTimes(2);
    fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
    await view.findByTestId('cate20.dex.trade.error');
    expect(http).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(http.mock.calls[0][1]?.body)).rawHex).toBe(secondPreview.rawHex);
  } finally {
    http.mockRestore();
  }
});

test('Tests that the DEX receives the signed bytes displayed for review only after Submit', async () => {
  const wallet = new TransactionService({
    server: { chainName: ChainNameEnum.catecashDevnetChainName }, readOnly: false,
    sellerWallet: () => ({ id: 'seller-a', tip: account.tip }),
  } as never, {} as never);
  const native = RPCModule.cate20DexPreviewIntent as jest.Mock;
  native.mockClear();
  (RPCModule.cate20DexValidateIntent as jest.Mock).mockResolvedValueOnce('valid');
  const transaction = { ...signed, nonce: account.nextNonce, rawHex: 'ff00aabb' };
  native.mockResolvedValueOnce(JSON.stringify({ kind: 'preview', preview: transaction }));
  const http = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
    JSON.stringify({ error: 'node_rejected' }), { status: 400 },
  ));
  try {
    const preview = jest.fn(async args => ({ kind: 'sent', receipt: await wallet.previewCate20DexIntent(args) }));
    const submit = jest.fn(async (args, reviewedIntent) => ({
      kind: 'sent', receipt: await wallet.createCate20DexIntent(args, reviewedIntent),
    }));
    const view = render(sell(preview, submit));
    await startReview(view);
    await view.findByText('cate20-dex-sell.nonce: 2');
    expect(http).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
    await view.findByTestId('cate20.dex.trade.error');
    expect(native).toHaveBeenCalledTimes(1);
    expect(RPCModule.cate20DexBuildIntent).not.toHaveBeenCalled();
    expect(http).toHaveBeenCalledTimes(1);
    const [url, request] = http.mock.calls[0];
    expect(url).toBe('https://relay-devnet.catecash.com/dex/intents');
    expect(request?.method).toBe('POST');
    expect(JSON.parse(String(request?.body))).toEqual({
      source, rawHex: transaction.rawHex, anchorCatemoto: transaction.anchorCatemoto,
      terms: { ticker: transaction.ticker, amount: transaction.amount, priceCatemoto: transaction.priceCatemoto,
        nonce: transaction.nonce, expiryHeight: String(transaction.expiryHeight) },
    });
  } finally {
    http.mockRestore();
  }
});

test('Tests that the seller sees exact signed values when reviewing a sale', async () => {
  const submit = jest.fn();
  const preview = jest.fn().mockResolvedValue(reviewed({
    ...signed, amount: '50000001', priceCatemoto: '18446744073709551615',
  }));
  const view = render(sell(preview, submit));
  await startReview(view, '0.50000001', '18446744073709551615');
  expect(await view.findByTestId('cate20.dex.sell.summary')).toHaveTextContent('0.50000001 IOSDVQ');
  expect(view.getByText(source)).toBeTruthy();
  expect(view.getByText(signed.fundingTxid)).toBeTruthy();
  for (const [label, display] of Object.entries({
    'sale-price': '184467440737.09551615 CATE', nonce: signed.nonce, expiry: '46900',
    fee: '0.00001001 CATE', 'anchor-value': '0.00002 CATE', 'anchor-index': '1',
    required: '0.00003001 CATE', 'funding-index': '7',
    'funding-value': '90071992.54740993 CATE', change: '90071992.54737992 CATE',
  })) expect(view.getByText(`cate20-dex-sell.${label}: ${display}`)).toBeTruthy();
  for (const field of ['price', 'amount', 'anchor', 'expiry'])
    expect(view.queryByTestId(`cate20.dex.sell.${field}`)).toBeNull();
  expect(preview).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
});

test('Tests that submission uses the new signed transaction when the seller edits the anchor', async () => {
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'submitted', txid: 'a'.repeat(64) } });
  const edited = { ...signed, rawHex: 'cafe', anchorCatemoto: '3000', requiredCatemoto: '4001',
    fundingCatemoto: '4001', changeCatemoto: '0' };
  const preview = jest.fn().mockResolvedValueOnce(reviewed()).mockResolvedValueOnce(reviewed(edited));
  const view = render(sell(preview, submit));
  await startReview(view);
  fireEvent.press(await view.findByTestId('cate20.dex.sell.edit'));
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(view.getByTestId('cate20.dex.sell.anchor').props.value).toBe('2000');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.anchor'), '3000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await view.findByText('cate20-dex-sell.change: 0 CATE');
  const terms = {
    chain: ChainNameEnum.catecashDevnetChainName, source, ticker: 'IOSDVQ', amount: '50000000',
    priceCatemoto: '5000', expiryHeight: 46900, anchorCatemoto: '3000',
  };
  expect(preview).toHaveBeenLastCalledWith({ ...terms, reviewTip: account.tip, tokenDecimals: 8 });
  expect(submit).not.toHaveBeenCalled();
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
  await waitFor(() => expect(submit).toHaveBeenCalledWith(terms, edited));
  expect(submit.mock.calls[0][1]).toBe(edited);
  await view.findByText('a'.repeat(64));
});

test('Tests that the signed review closes when the chain reaches expiry', async () => {
  const submit = jest.fn();
  const screen = sell(jest.fn().mockResolvedValue(reviewed()), submit);
  const view = render(screen);
  await startReview(view);
  await view.findByTestId('cate20.dex.sell.submit');
  view.rerender(React.cloneElement(screen, { value: { ...screen.props.value,
    info: { ...defaultAppContextLoaded.info, latestBlock: signed.expiryHeight } } }));
  await view.findByText('cate20-dex.intent-expired');
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

test.each([
  ['seller_funding_invalid', { fundingTxid: 'ef'.repeat(32) }, 'funding-txid'],
  ['stale_nonce', { nonce: '9007199254740994' }, 'nonce'],
  ['intent_fee_invalid', { feeCatemoto: '1002', requiredCatemoto: '3002', changeCatemoto: '9007199254737991' }, 'fee'],
] as const)('Requires a second confirmation after %s', async (code, change, label) => {
  const replacement = { ...signed, ...change, rawHex: 'face' };
  const preview = jest.fn().mockResolvedValueOnce(reviewed()).mockResolvedValueOnce(reviewed(replacement));
  const submit = jest.fn().mockResolvedValueOnce({ kind: 'sent', receipt: { kind: 'error', code } })
    .mockResolvedValueOnce({ kind: 'sent', receipt: { kind: 'submitted', txid: 'a'.repeat(64) } });
  const view = render(sell(preview, submit));
  await startReview(view);
  fireEvent.press(await view.findByTestId('cate20.dex.sell.submit'));
  expect((await view.findByTestId('cate20.dex.sell.changed')).props.children).toContain('cate20-dex-sell.' + label);
  expect(preview).toHaveBeenCalledTimes(2);
  expect(submit).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
  await view.findByText('a'.repeat(64));
  expect(submit.mock.calls[1][1]).toBe(replacement);
});

test.each([
  ['broadcast_unknown', 'cate20-dex.broadcast-unknown', true],
  ['insufficient_token_balance', 'cate20-dex-sell.balance-changed', false],
] as const)('Tests that the sale requires a new review when submission returns %s', async (code, key, blocked) => {
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code } });
  const view = render(sell(jest.fn().mockResolvedValue(reviewed()), submit));
  await startReview(view);
  fireEvent.press(await view.findByTestId('cate20.dex.sell.submit'));
  await view.findByText(key);
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(blocked);
  expect(submit).toHaveBeenCalledTimes(1);
});

test.each(['wallet', 'network', 'address'])(
  'Tests that review closes when the %s changes', async change => {
    const preview = jest.fn().mockResolvedValue(reviewed());
    const submit = jest.fn();
    const view = render(sell(preview, submit));
    await startReview(view);
    await view.findByTestId('cate20.dex.sell.submit');
    view.rerender(sell(preview, submit, change === 'wallet' ? 'seller-b' : 'seller-a',
      change === 'network' ? ChainNameEnum.catecashTestnetChainName : ChainNameEnum.catecashDevnetChainName,
      change === 'address' ? second : source));
    expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
    expect(view.queryByText(signed.fundingTxid)).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  },
);

test.each(['wallet', 'network', 'address'])(
  'Tests that a late preview is discarded when the %s changes during signing', async change => {
    let finish: (response: ReturnType<typeof reviewed>) => void;
    const pending = new Promise<ReturnType<typeof reviewed>>(resolve => { finish = resolve; });
    const preview = jest.fn().mockReturnValue(pending);
    const submit = jest.fn();
    const view = render(sell(preview, submit));
    await startReview(view);
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect(view.getByTestId('cate20.dex.sell.review').props.accessibilityState.disabled).toBe(true);
    view.rerender(sell(preview, submit, change === 'wallet' ? 'seller-b' : 'seller-a',
      change === 'network' ? ChainNameEnum.catecashTestnetChainName : ChainNameEnum.catecashDevnetChainName,
      change === 'address' ? second : source));
    await view.findByTestId(change === 'network' ? 'cate20.dex.sell.error' : 'cate20.dex.sell.amount');
    await act(async () => { finish(reviewed()); await pending; });
    view.rerender(sell(preview, submit));
    await view.findByTestId('cate20.dex.sell.amount');
    expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

test.each([
  ['amount', '0.25', { amount: '25000000' }],
  ['price', '5001', { priceCatemoto: '5001' }],
  ['expiry', '46901', { expiryHeight: 46901 }],
  ['anchor', '3000', { anchorCatemoto: '3000', requiredCatemoto: '4001', changeCatemoto: '9007199254736992' }],
  ['token', 'NEW', { ticker: 'NEW' }],
  ['address', second, { seller: second }],
] as const)('Tests that changing %s requires a fresh signed preview before submission', async (field, input, change) => {
  const tokens = [...account.tokens, { ...account.tokens[0], ticker: 'NEW' }];
  accounts.mockResolvedValue([{ ...account, tokens }, { ...account, address: second, tokens }]);
  const edited = { ...signed, ...change, rawHex: 'deadbeef', nonce: '7' };
  const preview = jest.fn().mockResolvedValueOnce(reviewed()).mockResolvedValueOnce(reviewed(edited));
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code: 'node_rejected' } });
  const screen = sell(preview, submit);
  const view = render(React.cloneElement(screen, { value: { ...screen.props.value,
    addresses: [source, second].map(address => ({ address, addressKind: AddressKindEnum.t })) } }));
  await startReview(view);
  fireEvent.press(await view.findByTestId('cate20.dex.sell.edit'));
  if (field === 'token' || field === 'address')
    fireEvent.press(view.getByTestId(`cate20.dex.sell.${field}.${input}`));
  else fireEvent.changeText(view.getByTestId(`cate20.dex.sell.${field}`), input);
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(view.queryByText(signed.fundingTxid)).toBeNull();
  expect(preview).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await view.findByText('cate20-dex-sell.nonce: 7');
  const terms = { chain: ChainNameEnum.catecashDevnetChainName, source: edited.seller,
    ticker: edited.ticker, amount: edited.amount, priceCatemoto: edited.priceCatemoto,
    expiryHeight: edited.expiryHeight, anchorCatemoto: edited.anchorCatemoto };
  expect(preview).toHaveBeenLastCalledWith({ ...terms, reviewTip: account.tip, tokenDecimals: 8 });
  expect(preview).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
  await view.findByTestId('cate20.dex.trade.error');
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(terms, edited);
  expect(submit.mock.calls[0][1]).toBe(edited);
});

test.each([
  ['insufficient_funds', 'cate20-dex.insufficient-funds'],
  ['stale_wallet_data', 'cate20-dex-sell.stale-wallet-data'],
  ['relay_stale', 'cate20-dex.relay-stale'],
  ['invalid_terms', 'cate20-dex.invalid-terms'],
  ['invalid_preview', 'cate20-dex.invalid-response'],
  ['signing_failed', 'cate20-dex-sell.signing-failed'],
])('Tests that the seller can correct the form when preview fails with %s', async (code, key) => {
  const submit = jest.fn();
  const preview = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code } });
  const view = render(sell(preview, submit));
  await startReview(view);
  await view.findByText(key);
  expect(view.getByTestId('cate20.dex.sell.amount').props.editable).toBe(true);
  expect(view.queryByTestId('cate20.dex.sell.submit')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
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
    previewCate20DexIntent: jest.fn().mockResolvedValue(reviewed()),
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
