import 'react-native';
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: React.EffectCallback) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@ui/primitives/Button', () => {
  const ReactNative = require('react-native');
  const ReactLib = require('react');
  return { __esModule: true, default: ({ title, onPress, disabled, testID }: {
    title: string; onPress: () => void; disabled?: boolean; testID?: string;
  }) => ReactLib.createElement(ReactNative.Pressable, { onPress, disabled, testID },
    ReactLib.createElement(ReactNative.Text, null, title)) };
});
jest.mock('@app/services/cate20Dex', () => ({
  CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO: '2000',
  cate20DexReady: jest.fn(),
  cate20DexListedIntent: jest.fn(),
  cate20DexOfferSummaries: jest.fn(),
  cate20DexFullSignedOffer: jest.fn(),
  cate20DexPollTradeStatus: jest.fn(),
}));

import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts } from '@app/services/cate20';
import { cate20DexFullSignedOffer, cate20DexListedIntent,
  cate20DexOfferSummaries, cate20DexPollTradeStatus, cate20DexReady } from '@app/services/cate20Dex';
import Cate20Buy from '@screens/Cate20Dex/Cate20Buy';
import Cate20Sell from '@screens/Send/components/Cate20Sell';

jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'),
  cate20Accounts: jest.fn(),
}));

const id = 'ab'.repeat(32);
const source = 'yPvGkHo36P4Nn5vjxv5sM3jP3rngvHiSH3v';
const account = { network: 'devnet', address: source, scannedHeight: 46800, tip: 46800,
  nextNonce: '2', tokens: [{ ticker: 'IOSDVQ', amount: '100000000', decimals: 8 }] };
const intent = { txid: id, ticker: 'IOSDVQ', amount: '50000000', priceCatemoto: '5000', expiryHeight: 46900 };
const offer = { id, seller: source, intent, status: 'open' };
const context = {
  ...defaultAppContextLoaded,
  walletChainName: ChainNameEnum.catecashDevnetChainName,
  addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
  translate: (key: string) => key,
};
const ready = cate20DexReady as jest.Mock;
const listed = cate20DexListedIntent as jest.Mock;
const summaries = cate20DexOfferSummaries as jest.Mock;
const detail = cate20DexFullSignedOffer as jest.Mock;
const poll = cate20DexPollTradeStatus as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  (cate20Accounts as jest.Mock).mockResolvedValue([account]);
  ready.mockResolvedValue({ kind: 'readyIntent', data: intent });
  listed.mockResolvedValue({ kind: 'listing', data: { status: 'awaiting_signature' } });
  summaries.mockResolvedValue({ kind: 'offerSummaries', data: [offer] });
  detail.mockResolvedValue({ kind: 'signedOffer', data: offer });
  poll.mockReturnValue(new Promise(() => {}));
});

it('waits for relay acceptance before listing and shows the open offer', async () => {
  let accept: ((value: unknown) => void) | undefined;
  ready.mockReturnValue(new Promise(resolve => { accept = resolve; }));
  const sign = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'publishedOffer', data: offer } });
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'submitted', txid: id } });
  const view = render(<ContextAppLoadedProvider value={{ ...context,
    createCate20DexIntent: submit, signCate20DexOffer: sign,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.submit')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
  await waitFor(() => expect(ready).toHaveBeenCalledWith(context.walletChainName, id));
  expect(view.queryByTestId('cate20.dex.sell.list')).toBeNull();
  accept?.({ kind: 'readyIntent', data: intent });
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.list')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.sell.list'));
  await waitFor(() => expect(sign).toHaveBeenCalledWith({ chain: context.walletChainName, source, id }));
  expect(listed).toHaveBeenCalledWith(context.walletChainName, id);
  await waitFor(() => expect(view.getByText('cate20-dex-sell.offer-open')).toBeTruthy());
});

it('shows broadcast and pending relay before complete, then complete only on relay accounting', async () => {
  let onStatus: ((value: unknown) => void) | undefined;
  poll.mockImplementation((_chain, _id, callback) => { onStatus = callback; return new Promise(() => {}); });
  const complete = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'fillBroadcast',
    data: { id, txid: 'cd'.repeat(32), relayTip: { height: 1, hash: id, source: 'relay' } } } });
  const view = render(<ContextAppLoadedProvider value={{ ...context,
    completeCate20DexFill: complete,
  }}><Cate20Buy /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId(`cate20.dex.buy.offer.${id}`)).toBeTruthy());
  fireEvent.press(view.getByTestId(`cate20.dex.buy.offer.${id}`));
  await waitFor(() => expect(view.getByTestId('cate20.dex.buy.confirm')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.buy.confirm'));
  await waitFor(() => expect(complete).toHaveBeenCalledWith({ chain: context.walletChainName, source, id }));
  await waitFor(() => expect(view.getByTestId('cate20.dex.buy.status')).toHaveTextContent('cate20-dex-buy.broadcast'));
  expect(view.queryByText('cate20-dex-buy.complete')).toBeNull();
  onStatus?.({ id, status: 'pending_relay', txid: 'cd'.repeat(32), confirmations: 1 });
  await waitFor(() => expect(view.getByTestId('cate20.dex.buy.status')).toHaveTextContent('cate20-dex-buy.pending-relay'));
  expect(view.queryByText('cate20-dex-buy.complete')).toBeNull();
  onStatus?.({ id, status: 'complete', txid: 'cd'.repeat(32), confirmations: 1 });
  await waitFor(() => expect(view.getByTestId('cate20.dex.buy.status')).toHaveTextContent('cate20-dex-buy.complete'));
});

it('shows the native rejection and never starts relay completion tracking', async () => {
  const complete = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code: 'DexInsufficientFunds' } });
  const view = render(<ContextAppLoadedProvider value={{ ...context,
    completeCate20DexFill: complete,
  }}><Cate20Buy /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId(`cate20.dex.buy.offer.${id}`)).toBeTruthy());
  fireEvent.press(view.getByTestId(`cate20.dex.buy.offer.${id}`));
  await waitFor(() => expect(view.getByTestId('cate20.dex.buy.confirm')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.buy.confirm'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.trade.error'))
    .toHaveTextContent('cate20-dex.insufficient-funds'));
  expect(poll).not.toHaveBeenCalled();
});

it('shows a DEX rejection and never starts relay completion tracking', async () => {
  const complete = jest.fn().mockResolvedValue({ kind: 'sent', receipt: {
    kind: 'error', code: 'request_rejected', errorKey: 'cate20-dex.request-rejected',
  } });
  const view = render(<ContextAppLoadedProvider value={{ ...context,
    completeCate20DexFill: complete,
  }}><Cate20Buy /></ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId(`cate20.dex.buy.offer.${id}`)).toBeTruthy());
  fireEvent.press(view.getByTestId(`cate20.dex.buy.offer.${id}`));
  await waitFor(() => expect(view.getByTestId('cate20.dex.buy.confirm')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.buy.confirm'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.trade.error'))
    .toHaveTextContent('cate20-dex.request-rejected'));
  expect(poll).not.toHaveBeenCalled();
});
