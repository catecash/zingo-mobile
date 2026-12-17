import 'react-native';
import React from 'react';
import { space20 } from '@app/theme';
import { RPCSyncScanRangePriorityStatusEnum as Priority } from '@app/walletBackend/enums/RPCSyncScanRangePriorityStatusEnum';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

let mockTabHeight = 88;
let mockBottomInset = 34;
jest.mock('@react-navigation/bottom-tabs', () => ({
  useBottomTabBarHeight: () => mockTabHeight,
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ bottom: mockBottomInset, top: 0, left: 0, right: 0 }),
}));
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
}));

jest.mock('@app/services/cate20BuyerStatus', () => ({
  checkBuyerStatus: jest.fn(),
}));

jest.mock('@app/services/cate20SellerStore', () => ({
  ...jest.requireActual('@app/services/cate20SellerStore'),
  reconcileSellerOffer: jest.fn(),
}));
import { reconcileSellerOffer } from '@app/services/cate20SellerStore';
jest.mock('@app/services/cate20SellerReadiness', () => ({
  checkSellerReadiness: jest.fn(),
  matchesSellerIntent: jest.fn(),
}));
import { checkSellerReadiness, matchesSellerIntent } from '@app/services/cate20SellerReadiness';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AddressKindEnum, ChainNameEnum, TransparentAddressClass } from '@app/AppState';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import { ContextAppLoadedProvider, defaultAppContextLoaded } from '@app/context';
import { cate20Accounts } from '@app/services/cate20';
import type { Cate20DexOpenSignedOfferRow } from '@app/services/cate20Dex';
import { cate20DexListedIntent, cate20DexOfferSummaries, cate20DexReady } from '@app/services/cate20Dex';
import { checkBuyerStatus } from '@app/services/cate20BuyerStatus';
import type { BuyerFill } from '@app/services/cate20BuyerStore';
import type { Cate20DexFillPreview } from '@app/walletBackend';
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
const offer = { id, seller: '01'.repeat(20), intent: { ...intent, nonce: '2' }, status: 'open' };
const context = {
  ...defaultAppContextLoaded, walletId: 'seller-wallet',
  info: { ...defaultAppContextLoaded.info, latestBlock: account.tip },
  walletChainName: ChainNameEnum.catecashDevnetChainName,
  addresses: [{ address: source, addressKind: AddressKindEnum.t }] as never,
  translate: (key: string) => key,
};
const check = checkSellerReadiness as jest.Mock;
const accepted = { kind: 'ready', confirmations: 2, tip: account.tip };
const saved = { ...intent, seller: source, nonce: '2', anchorCatemoto: '2000', uncertain: false, tokenDecimals: 8 };
const publication = { ...saved, offerId: id, offerHash: 'ef'.repeat(32) };
const published = { ...publication, listed: true };
const pendingPublication = { ...publication, publicationPending: true } as const;
const openOffer = { kind: 'open', confirmations: 3, tip: account.tip };
const anchor = { txid: Array<number>(32).fill(0xab), vout: 1, value_zat: 2000, pubkey: [2], script_sig: [1] };
const signedRow: Cate20DexOpenSignedOfferRow = {
  id, status: 'open', seller: source,
  intent: { ...intent, status: 'accepted', id: id + ':1', network: 'devnet', seller: source, nonce: '2',
    anchorVout: 1, acceptedHeight: account.tip - 1, tip: account.tip, scannedHeight: account.tip,
    scannedHash: id, confirmations: 2, intentActivationHeight: 1 },
  relayTip: { height: account.tip, hash: id, source: 'relay' },
  offer: { seller: [anchor, { ...anchor, txid: Array<number>(32).fill(0xcd), vout: 0 }],
    intent_txid: anchor.txid, intent_record: [1], fill_record: [2], payout_zat: 5000, expiry_height: intent.expiryHeight },
};
const ready = cate20DexReady as jest.Mock;
const listed = cate20DexListedIntent as jest.Mock;
const summaries = cate20DexOfferSummaries as jest.Mock;
const buyerStatus = jest.mocked(checkBuyerStatus);

beforeEach(() => {
  jest.clearAllMocks();
  check.mockResolvedValue(accepted);
  (matchesSellerIntent as jest.Mock).mockReturnValue(true);
  (cate20Accounts as jest.Mock).mockResolvedValue([account]);
  ready.mockResolvedValue({ kind: 'readyIntent', data: intent });
  listed.mockResolvedValue({ kind: 'listing', data: { status: 'awaiting_signature', intent } });
  summaries.mockResolvedValue({ kind: 'offerSummaries', data: [offer] });
  buyerStatus.mockReset().mockResolvedValue({ kind: 'broadcast', confirmations: 0 });
});

it('Tests that a Testnet wallet loads offers and seller balances.', async () => {
  const address = 'EMHKsQKxJbucJ4NBdJ9xZ9ZdDayLWutX19e';
  const testnet = { ...context, walletId: 'testnet-wallet',
    walletChainName: ChainNameEnum.catecashTestnetChainName,
    addresses: [{ address, addressKind: AddressKindEnum.t }] as never };
  (cate20Accounts as jest.Mock).mockResolvedValue([{ ...account, network: 'testnet', address }]);
  const buy = render(<ContextAppLoadedProvider value={testnet}><Cate20Buy /></ContextAppLoadedProvider>);
  await waitFor(() => expect(summaries).toHaveBeenCalledWith(ChainNameEnum.catecashTestnetChainName));
  await waitFor(() => expect(buy.getByTestId(`cate20.dex.buy.offer.${id}`)).toBeTruthy());
  buy.unmount();
  const sell = render(<ContextAppLoadedProvider value={testnet}>
    <Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await waitFor(() => expect(cate20Accounts).toHaveBeenCalledWith(
    ChainNameEnum.catecashTestnetChainName, [address]));
  await waitFor(() => expect(sell.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
});

it('waits for relay acceptance before listing and shows the open offer', async () => {
  let accept: ((value: unknown) => void) | undefined;
  check.mockReturnValueOnce(new Promise(resolve => { accept = resolve; }));
  const sign = jest.fn(async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(published));
    check.mockResolvedValue(openOffer);
    return { kind: 'sent', receipt: { kind: 'publishedOffer', data: signedRow } } as const;
  });
  const submit = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'submitted', txid: id } });
  const view = render(<ContextAppLoadedProvider value={{ ...context,
    previewCate20DexIntent: jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'preview', preview: {
      ...intent, seller: source, nonce: '2', anchorCatemoto: '2000', anchorVout: 1,
      feeCatemoto: '1000', requiredCatemoto: '3000', fundingTxid: 'cd'.repeat(32),
      fundingVout: 0, fundingCatemoto: '3000', changeCatemoto: '0', rawHex: 'abcd',
    } } }),
    createCate20DexIntent: submit, signCate20DexOffer: sign,
  }}><Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.amount')).toBeTruthy());
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.amount'), '0.5');
  fireEvent.changeText(view.getByTestId('cate20.dex.sell.price'), '5000');
  fireEvent.press(view.getByTestId('cate20.dex.sell.review'));
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.submit')).toBeTruthy());
  fireEvent.press(view.getByTestId('cate20.dex.sell.submit'));
  await waitFor(() => expect(check).toHaveBeenCalledWith(context.walletChainName, saved, account.tip, expect.anything()));
  expect(view.getByTestId('cate20.dex.sell.list')).toBeDisabled();
  accept?.(accepted);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.list')).toBeEnabled());
  fireEvent.press(view.getByTestId('cate20.dex.sell.list'));
  await waitFor(() => expect(sign).toHaveBeenCalledWith({ chain: context.walletChainName, source, id }));
  expect(listed).not.toHaveBeenCalled();
  await waitFor(() => expect(view.getByText('cate20-dex-sell.offer-open')).toBeTruthy());
});

it.each([
  { kind: 'pending' }, { kind: 'pending_relay', confirmations: 1 },
  { kind: 'error', code: 'relay_stale' }, { kind: 'error', code: 'dex_unavailable' },
  { kind: 'expired' }, { kind: 'filled', fillTxid: 'c'.repeat(64) },
])('Tests that a restored intent blocks listing when its status is %j.', async state => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify({ ...saved, uncertain: true }));
  (cate20Accounts as jest.Mock).mockResolvedValue([]);
  check.mockResolvedValue(state);
  const view = render(<ContextAppLoadedProvider value={context}>
    <Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await view.findByText(id);
  await waitFor(() => expect(check).toHaveBeenCalled());
  const list = view.queryByTestId('cate20.dex.sell.list');
  if (list) expect(list).toBeDisabled();
  expect(view.queryByTestId('cate20.dex.sell.review')).toBeNull();
  expect(listed).not.toHaveBeenCalled();
});

it.each([
  [openOffer, 'offer-open'], [{ kind: 'submitting' }, 'submitting'],
  [{ kind: 'broadcast', fillTxid: 'de'.repeat(32) }, 'broadcast'],
  [{ kind: 'pending_relay', confirmations: 1 }, 'pending-fill'],
  [{ kind: 'failed', code: 'spent' }, 'spent'],
  [{ kind: 'failed', code: 'relay_inert' }, 'relay-inert'],
  [{ kind: 'failed', code: 'offer_not_found' }, 'offer-missing'],
  [{ kind: 'filled', fillTxid: 'de'.repeat(32) }, 'filled'],
  [{ kind: 'expired' }, 'expired'],
] as const)('Tests that a restored offer shows the relay status %j.', async (state, key) => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(published));
  (cate20Accounts as jest.Mock).mockResolvedValue([]);
  check.mockResolvedValue(state);
  const sign = jest.fn();
  const view = render(<ContextAppLoadedProvider value={{ ...context, signCate20DexOffer: sign }}>
    <Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await view.findByText('cate20-dex-sell.' + key);
  expect(view.getByTestId('cate20.dex.sell.id')).toHaveTextContent(id);
  expect(view.getByTestId('cate20.dex.sell.quantity')).toHaveTextContent('0.5 IOSDVQ');
  expect(view.getByText('cate20-dex-sell.sale-price: 0.00005 CATE')).toBeTruthy();
  expect(view.getByText('cate20-dex-sell.expiry: 46900')).toBeTruthy();
  expect(view.queryByTestId('cate20.dex.sell.list')).toBeNull();
  expect(sign).not.toHaveBeenCalled();
});

it('Tests that repeated taps publish once and uncertain publication allows only a status check.', async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(saved));
  let finish!: () => void;
  const sign = jest.fn(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(pendingPublication));
    check.mockResolvedValue({ kind: 'submitting' });
    return { kind: 'sent', receipt: { kind: 'error', code: 'publication_unknown' } } as const;
  });
  const reconcile = jest.mocked(reconcileSellerOffer);
  reconcile.mockResolvedValueOnce(pendingPublication).mockResolvedValueOnce(published);
  const view = render(<ContextAppLoadedProvider value={{ ...context, signCate20DexOffer: sign }}>
    <Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.list')).toBeEnabled());
  const button = view.getByTestId('cate20.dex.sell.list');
  fireEvent.press(button);
  fireEvent.press(button);
  await waitFor(() => expect(sign).toHaveBeenCalledTimes(1));
  await act(async () => { finish(); });
  await view.findByText('cate20-dex-sell.publication-pending');
  expect(view.queryByTestId('cate20.dex.sell.list')).toBeNull();
  check.mockResolvedValue(openOffer);
  fireEvent.press(view.getByTestId('cate20.dex.sell.retry'));
  await view.findByText('cate20-dex-sell.offer-open');
  expect(sign).toHaveBeenCalledTimes(1);
  expect(reconcile).toHaveBeenCalledTimes(2);
});

it('Tests that a spent input disables listing until the seller rechecks the intent.', async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(saved));
  const sign = jest.fn().mockResolvedValue({ kind: 'sent', receipt: { kind: 'error', code: 'DexSpentInput' } });
  const view = render(<ContextAppLoadedProvider value={{ ...context, signCate20DexOffer: sign }}>
    <Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.list')).toBeEnabled());
  fireEvent.press(view.getByTestId('cate20.dex.sell.list'));
  await view.findByText('cate20-dex.spent-input');
  expect(view.getByTestId('cate20.dex.sell.list')).toBeDisabled();
  expect(sign).toHaveBeenCalledTimes(1);
});

it('Tests that a reorganization during the final check prevents listing.', async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(saved));
  check.mockResolvedValueOnce(accepted).mockResolvedValue({ kind: 'pending' });
  const sign = jest.fn();
  const view = render(<ContextAppLoadedProvider value={{ ...context, signCate20DexOffer: sign }}>
    <Cate20Sell initialTicker="IOSDVQ" onClose={jest.fn()} />
  </ContextAppLoadedProvider>);
  await waitFor(() => expect(view.getByTestId('cate20.dex.sell.list')).toBeEnabled());
  fireEvent.press(view.getByTestId('cate20.dex.sell.list'));
  await waitFor(() => expect(check).toHaveBeenCalledTimes(3));
  expect(view.getByTestId('cate20.dex.sell.list')).toBeDisabled();
  expect(listed).not.toHaveBeenCalled();
  expect(sign).not.toHaveBeenCalled();
});

const second = 'yPbmJugVN3jtgNQWMmGHWnCoTnRiHMo14mZ';
const purchase: Cate20DexFillPreview = {
  id, source, buyer: '02'.repeat(20), seller: offer.seller, ticker: intent.ticker, amount: intent.amount,
  nonce: '2', priceCatemoto: intent.priceCatemoto, expiryHeight: intent.expiryHeight, feeCatemoto: '4000',
  requiredCatemoto: '9000', changeCatemoto: '1000', fundingTxid: 'de'.repeat(32), fundingVout: 7,
  fundingCatemoto: '10000', rawHex: 'abcd', txid: 'cd'.repeat(32),
};
const recorded: BuyerFill = {
  id, buyer: purchase.buyer, seller: purchase.seller, amount: purchase.amount,
  ticker: purchase.ticker, priceCatemoto: purchase.priceCatemoto, nonce: purchase.nonce,
  expiryHeight: purchase.expiryHeight, txid: purchase.txid, uncertain: false,
};
const received = (data = purchase) => ({ kind: 'sent', receipt: { kind: 'fillPreview', data } });
const rejected = (code: string) => ({ kind: 'sent', receipt: { kind: 'error', code } });
const buyerArgs = { chain: context.walletChainName, source, id };
const reviewId = 'cate20.dex.buy.preview';
const confirmId = 'cate20.dex.buy.confirm';
const offerId = 'cate20.dex.buy.offer.' + id;
const makePreview = jest.fn();
const complete = jest.fn();

function buyer(walletId = 'buyer-wallet', latestBlock = account.tip, scanned = latestBlock, priority = Priority.Scanned) {
  return <ContextAppLoadedProvider value={{ ...context, walletId, info: { ...context.info, latestBlock },
    syncingStatus: { sessionCaughtUp: true, sync_start_height: 1, percentage_total_outputs_scanned: 100,
      scan_ranges: [{ start_block: 1, end_block: scanned, priority }] },
    addresses: [source, second].map((address, index) =>
      new TransparentAddressClass(index, address, AddressKindEnum.t, RPCAddressScopeEnum.external)),
    previewCate20DexFill: makePreview, completeCate20DexFill: complete,
  }}><Cate20Buy /></ContextAppLoadedProvider>;
}

async function selectOffer() {
  const view = render(buyer());
  fireEvent.press(await view.findByTestId(offerId));
  return view;
}

async function reviewPurchase() {
  const view = await selectOffer();
  fireEvent.press(view.getByTestId(reviewId));
  await view.findByTestId(confirmId);
  return view;
}

describe('Buyer confirmation', () => {
  beforeEach(() => {
    mockTabHeight = 88;
    mockBottomInset = 34;
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(undefined);
    makePreview.mockReset().mockResolvedValue(received());
    complete.mockReset().mockResolvedValue(rejected('request_rejected'));
  });

  it('Tests that the purchase button stays outside the scroll area above the tabs when the bottom clearance changes.', async () => {
    const view = await reviewPurchase();
    const viewport = () => view.getByTestId('cate20.dex.buy.viewport');
    expect(view.getByTestId('cate20.dex.buy.actions')).toHaveStyle({ paddingBottom: space20 });
    expect(view.getByTestId('cate20.dex.buy.actions')).toContainElement(view.getByTestId(confirmId));
    expect(view.getByTestId('cate20.dex.buy.scroll')).not.toContainElement(view.getByTestId(confirmId));
    expect(viewport()).toHaveStyle({ paddingBottom: 88 });
    mockTabHeight = 66;
    mockBottomInset = 0;
    view.rerender(buyer());
    expect(viewport()).toHaveStyle({ paddingBottom: 66 });
    mockTabHeight = 0;
    mockBottomInset = 34;
    view.rerender(buyer());
    expect(viewport()).toHaveStyle({ paddingBottom: 34 });
    expect(view.getByTestId(confirmId)).toBeEnabled();
  });

  it('blocks review while mapping and discards the preview during a reorganization', async () => {
    const view = await selectOffer();
    view.rerender(buyer('buyer-wallet', account.tip, account.tip, Priority.ScannedWithoutMapping));
    fireEvent.press(view.getByTestId(reviewId));
    expect(makePreview).not.toHaveBeenCalled();
    expect(view.getByText('cate20-dex-buy.wallet-sync')).toBeTruthy();
    view.rerender(buyer());
    fireEvent.press(view.getByTestId(reviewId));
    await view.findByTestId(confirmId);
    view.rerender(buyer('buyer-wallet', account.tip, account.tip - 1));
    expect(view.queryByTestId(confirmId)).toBeNull();
    view.rerender(buyer());
    expect(view.getByTestId(reviewId)).toBeTruthy();
    expect(complete).not.toHaveBeenCalled();
  });

  it('Tests that confirmation submits the exact reviewed purchase once and follows the persisted fill.', async () => {
    const view = await reviewPurchase();
    expect(makePreview).toHaveBeenCalledWith(buyerArgs);
    expect(view.getByTestId('cate20.dex.buy.fee')).toHaveTextContent('cate20-dex-buy.fee: 0.00004 CATE');
    expect(view.getByTestId('cate20.dex.buy.total')).toHaveTextContent('cate20-dex-buy.total: 0.00009 CATE');
    expect(view.getByText(purchase.fundingTxid + ':7')).toBeTruthy();
    expect(view.getByText('cate20-dex-buy.funding-amount: 0.0001 CATE')).toBeTruthy();
    expect(view.getByText('cate20-dex-buy.change: 0.00001 CATE')).toBeTruthy();
    expect(view.getByText('cate20-dex-buy.price: 0.00005 CATE')).toBeTruthy();
    expect(complete).not.toHaveBeenCalled();
    let finish!: () => void;
    complete.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { finish = resolve; });
      (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(recorded));
      return { kind: 'sent', receipt: { kind: 'fillBroadcast', data: { id, txid: recorded.txid } } };
    });
    const confirm = view.getByTestId(confirmId);
    fireEvent.press(confirm);
    fireEvent.press(confirm);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith(buyerArgs, purchase);
    expect(complete.mock.calls[0][1]).toBe(purchase);
    await act(async () => { finish(); });
    await view.findByText('cate20-dex-buy.broadcast');
    expect(buyerStatus).toHaveBeenCalledWith(context.walletChainName, recorded, account.tip, expect.anything());
    expect(view.getByText(recorded.txid)).toBeTruthy();
    expect(view.queryByTestId(confirmId)).toBeNull();
    buyerStatus.mockResolvedValueOnce({ kind: 'pending_relay', confirmations: 1 });
    fireEvent.press(view.getByTestId('cate20.dex.buy.retry'));
    await view.findByText('cate20-dex-buy.pending-relay');
    expect(view.queryByTestId('cate20.dex.buy.clear')).toBeNull();
    buyerStatus.mockResolvedValueOnce({ kind: 'complete', confirmations: 2 });
    fireEvent.press(view.getByTestId('cate20.dex.buy.retry'));
    await view.findByText('cate20-dex-buy.complete');
    fireEvent.press(view.getByTestId('cate20.dex.buy.clear'));
    await view.findByTestId(offerId);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('Tests that insufficient funding prevents buyer confirmation.', async () => {
    makePreview.mockResolvedValueOnce(rejected('DexInsufficientFunds'));
    const view = await selectOffer();
    fireEvent.press(view.getByTestId(reviewId));
    await view.findByText('cate20-dex.insufficient-funds');
    expect(view.queryByTestId(confirmId)).toBeNull();
    expect(complete).not.toHaveBeenCalled();
    expect(buyerStatus).not.toHaveBeenCalled();
  });

  it.each([
    ['request_rejected', 'cate20-dex.request-rejected'],
    ['fill_changed', 'cate20-dex-buy.stale-review'],
    ['DexSpentInput', 'cate20-dex.spent-input'],
  ])('Tests that %s retires the reviewed purchase before retry.', async (code, key) => {
    complete.mockResolvedValueOnce(rejected(code));
    const view = await reviewPurchase();
    fireEvent.press(view.getByTestId(confirmId));
    await view.findByText(key);
    expect(view.queryByTestId(confirmId)).toBeNull();
    expect(view.getByTestId(reviewId)).toBeEnabled();
    expect(buyerStatus).not.toHaveBeenCalled();
  });

  it.each([
    { id: '12'.repeat(32) }, { source: second }, { seller: 'ff'.repeat(20) }, { ticker: 'DOG' },
    { amount: '2' }, { priceCatemoto: '1' }, { expiryHeight: 50000 }, { nonce: '3' },
  ])('Tests that a changed preview field %j requires another review.', async change => {
    makePreview.mockResolvedValueOnce(received({ ...purchase, ...change }));
    const view = await selectOffer();
    fireEvent.press(view.getByTestId(reviewId));
    await view.findByText('cate20-dex-buy.stale-review');
    expect(view.queryByTestId(confirmId)).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it('Tests that selecting a new funding address requires its own preview.', async () => {
    const view = await reviewPurchase();
    fireEvent.press(view.getByTestId('cate20.dex.buy.funding.' + second));
    expect(view.queryByTestId(confirmId)).toBeNull();
    expect(view.queryByTestId('cate20.dex.buy.fee')).toBeNull();
    makePreview.mockResolvedValueOnce(received({ ...purchase, source: second }));
    fireEvent.press(view.getByTestId(reviewId));
    await view.findByTestId(confirmId);
    expect(makePreview).toHaveBeenLastCalledWith({ ...buyerArgs, source: second });
    expect(complete).not.toHaveBeenCalled();
  });

  it('Tests that a wallet switch drops an in-flight preview before it resolves.', async () => {
    let resolvePreview!: (response: ReturnType<typeof received>) => void;
    makePreview.mockReturnValueOnce(new Promise(resolve => { resolvePreview = resolve; }));
    const view = await selectOffer();
    const review = view.getByTestId(reviewId);
    fireEvent.press(review);
    fireEvent.press(review);
    expect(makePreview).toHaveBeenCalledTimes(1);
    view.rerender(buyer('other-wallet'));
    await act(async () => { resolvePreview(received()); });
    await view.findByTestId(offerId);
    expect(view.queryByTestId(confirmId)).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it('Tests that expiry blocks submission after review.', async () => {
    const view = await reviewPurchase();
    view.rerender(buyer('buyer-wallet', intent.expiryHeight));
    await view.findByText('cate20-dex-buy.expired');
    expect(view.queryByTestId(confirmId)).toBeNull();
    view.rerender(buyer('buyer-wallet', intent.expiryHeight - 1));
    expect(view.getByTestId(reviewId)).toBeEnabled();
    expect(view.queryByTestId(confirmId)).toBeNull();
    expect(view.queryByTestId('cate20.dex.buy.fee')).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it('Tests that an uncertain fill restores after restart without submitting again.', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify({ ...recorded, uncertain: true }));
    const view = render(buyer());
    await view.findByText('cate20-dex-buy.uncertain');
    expect(view.getByText(recorded.txid)).toBeTruthy();
    expect(view.queryByTestId(offerId)).toBeNull();
    expect(makePreview).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
});
