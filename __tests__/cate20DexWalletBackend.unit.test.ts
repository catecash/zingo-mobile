jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: { syncCaughtUpInfo: jest.fn(), getLatestBlockWalletInfo: jest.fn(), cate20DexIntentTxid: jest.fn(), cate20DexSignOffer: jest.fn(), cate20DexCompleteFill: jest.fn(),
    cate20DexCompleteFillWithFee: jest.fn() },
}));
jest.mock('@app/services/SettingsFileImpl', () => ({
  __esModule: true,
  default: { readSettings: jest.fn() },
}));
jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'), parseCate20Intent: jest.fn(),
}));
jest.mock('@app/services/cate20Dex', () => ({
  cate20DexIntentReady: jest.fn(),
  cate20DexListedIntent: jest.fn(),
  cate20DexOfferDetails: jest.fn(),
  cate20DexVerifiedPurchase: jest.fn(),
  cate20DexPublishedOffer: jest.fn(),
  cate20DexBroadcastFill: jest.fn(),
  parseCate20DexSignedOffer: jest.fn(),
  parseCate20DexCompletedFill: jest.fn(),
}));
jest.mock('@app/walletBackend/utils/syncBracket', () => ({
  withSyncStopped: (run: () => Promise<unknown>) => run(),
}));

import { ChainNameEnum } from '@app/AppState';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RPCModule from '@app/RPCModule';
import SettingsFileImpl from '@app/services/SettingsFileImpl';
import { parseCate20Intent } from '@app/services/cate20';
import { loadSellerIntent, reconcileSellerOffer } from '@app/services/cate20SellerStore';
import { cate20DexListedIntent, cate20DexOfferDetails,
  cate20DexBroadcastFill, cate20DexVerifiedPurchase, cate20DexIntentReady,
  cate20DexPublishedOffer, parseCate20DexCompletedFill,
  parseCate20DexSignedOffer } from '@app/services/cate20Dex';
import { TransactionService } from '@app/walletBackend/modules/TransactionService';

const nativeSign = RPCModule.cate20DexSignOffer as jest.Mock;
const nativeFill = RPCModule.cate20DexCompleteFill as jest.Mock;
const nativeFillWithFee = RPCModule.cate20DexCompleteFillWithFee as jest.Mock;
const readSettings = SettingsFileImpl.readSettings as jest.Mock;
const ready = cate20DexIntentReady as jest.Mock;
const fullOffer = cate20DexVerifiedPurchase as jest.Mock;
const published = cate20DexPublishedOffer as jest.Mock;
const broadcast = cate20DexBroadcastFill as jest.Mock;
const parseIntent = parseCate20Intent as jest.Mock;
const parseOffer = parseCate20DexSignedOffer as jest.Mock;
const parseFill = parseCate20DexCompletedFill as jest.Mock;
const chain = ChainNameEnum.catecashDevnetChainName;
const id = 'ab'.repeat(32);
const args = { chain, source: 'yPYEyxYZSzSEecTs68bQZnTpMeo3MuXtkUM', id };
const rawReady = { txid: id, status: 'accepted', priceCatemoto: '1000' };
const sale = { seller: args.source, txid: id, expiryHeight: 200, ticker: 'CAT', amount: '100',
  priceCatemoto: '1000', nonce: '2', anchorCatemoto: '2000', uncertain: false };
const accepted = { ...sale, id: id + ':1', seller: '01'.repeat(20), anchorVout: 1,
  tip: 100, scannedHeight: 100, status: 'accepted' };
const offer = { intent_txid: Array(32).fill(0xab), seller: [{ value_zat: 2000 }, { value_zat: 3000 }] };
const awaiting = { id, status: 'awaiting_signature', intent: accepted, seller: accepted.seller };
const open = { ...awaiting, status: 'open', offer };
const list = cate20DexListedIntent as jest.Mock;
const detail = cate20DexOfferDetails as jest.Mock;
let stored: string;
const buyArgs = { chain, id, source: 'yPipwdkcKJPEGNJS79mPmFxjPnDZdYeXf66' };
const buyer = { txid: Array(32).fill(1), vout: 0, value_zat: 11000 };
const completed = { buyer, rawHex: 'aabb', txid: 'cd'.repeat(32), feeCatemoto: '10000',
  requiredCatemoto: '11000', changeCatemoto: '0' };
const receipt = { kind: 'fillBroadcast', data: { id, txid: completed.txid } };
let purchase: string | undefined;

async function review(backend: TransactionService) {
  const prepared = await backend.previewCate20DexFill(buyArgs);
  if (prepared.kind === 'error') throw new Error(prepared.code);
  return prepared.data;
}

function service() {
  const sync = { clearTimers: jest.fn(), configure: jest.fn() };
  return { backend: new TransactionService({ keepAwake: jest.fn(), server: { chainName: chain },
    sellerWallet: () => ({ id: 'wallet-a', tip: 100 }), readOnly: false } as never, sync as never), sync };
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(RPCModule.syncCaughtUpInfo).mockResolvedValue('{"caught_up":true}');
  jest.mocked(RPCModule.getLatestBlockWalletInfo).mockResolvedValue('{"height":100}');
  stored = JSON.stringify(sale);
  purchase = undefined;
  (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) =>
    key.startsWith('cate20:buyer:') ? purchase : stored);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, saved) => {
    if (key.startsWith('cate20:buyer:')) purchase = saved;
    else stored = saved;
  });
  jest.mocked(AsyncStorage.removeItem).mockImplementation(async () => { purchase = undefined; });
  nativeFill.mockResolvedValue(JSON.stringify(completed));
  nativeFillWithFee.mockResolvedValue(JSON.stringify(completed));
  parseFill.mockReturnValue(completed);
  jest.mocked(RPCModule.cate20DexIntentTxid).mockResolvedValue(completed.txid);
  broadcast.mockResolvedValue(receipt);
  list.mockResolvedValue({ kind: 'listing', data: awaiting });
  nativeSign.mockResolvedValue(JSON.stringify(offer));
  parseOffer.mockReturnValue(offer);
  published.mockResolvedValue({ kind: 'publishedOffer', data: open });
  readSettings.mockResolvedValue({});
  ready.mockResolvedValue({ httpStatus: 200, body: rawReady });
  parseIntent.mockReturnValue(accepted);
  fullOffer.mockResolvedValue({ kind: 'signedOffer', data: { intent: accepted, offer } });
});

it('uses the saved custom fee through the native call', async () => {
  readSettings.mockResolvedValue({ dexTradeFeeCatemoto: '10000' });
  await review(service().backend);
  expect(nativeFillWithFee).toHaveBeenCalledWith(buyArgs.source, JSON.stringify(accepted),
    JSON.stringify(offer), '10000');
  expect(nativeFill).not.toHaveBeenCalled();
});

it('Tests that native signing receives the reviewed anchor and matching accepted intent.', async () => {
  const result = { kind: 'publishedOffer', data: open };
  const { backend, sync } = service();

  await expect(backend.signCate20DexOffer(args)).resolves.toEqual(result);
  expect(nativeSign).toHaveBeenCalledWith(args.source, JSON.stringify({ ...accepted, reviewedAnchorCatemoto: '2000' }));
  expect(ready).toHaveBeenCalledTimes(2);
  expect(JSON.parse(stored)).toMatchObject({ listed: true, offerId: id, offerHash: expect.any(String) });
  expect(parseOffer).toHaveBeenCalledWith(offer, accepted);
  expect(published).toHaveBeenCalledWith(chain, offer);
  expect(sync.configure).toHaveBeenCalledTimes(1);
});

it.each([{ nonce: '3' }, { priceCatemoto: '999' }, { seller: '02'.repeat(20) }, { expiryHeight: 201 },
  { txid: 'cd'.repeat(32) }, { anchorVout: 0 }, { amount: '12' }, { ticker: 'DOG' }])(
  'Tests that signing stops when the accepted sale differs from the stored intent (%j).', async change => {
    parseIntent.mockReturnValue({ ...accepted, ...change });
    await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'DexInvalidTerms' });
    expect(nativeSign).not.toHaveBeenCalled();
  },
);

it.each(['readiness', 'storage'])('Tests that signing stops when the wallet changes during %s.', async stage => {
  const { backend } = service();
  const switchWallet = () => { backend.config.sellerWallet = () => ({ id: 'wallet-b', tip: 100 }); };
  if (stage === 'readiness') ready.mockImplementation(async () => {
    switchWallet();
    return { httpStatus: 200, body: rawReady };
  });
  else jest.mocked(AsyncStorage.getItem).mockImplementation(async () => {
    switchWallet();
    return JSON.stringify(sale);
  });
  await expect(backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'DexInvalidTerms' });
  expect(nativeSign).not.toHaveBeenCalled();
});

it.each([{ listed: true }, { seller: 'other' }, { txid: 'cd'.repeat(32) }])(
  'Tests that signing stops when the saved sale is unavailable for listing (%j).', async change => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify({ ...sale, ...change }));
    await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'DexInvalidTerms' });
    expect(nativeSign).not.toHaveBeenCalled();
  },
);

it('Tests that concurrent listing attempts reserve the seller once across wallet services.', async () => {
  const calls = await Promise.all([service().backend.signCate20DexOffer(args), service().backend.signCate20DexOffer(args)]);
  expect(calls.map(call => call.kind).sort()).toEqual(['error', 'publishedOffer']);
  expect(list).toHaveBeenCalledTimes(1);
  expect(nativeSign).toHaveBeenCalledTimes(1);
  expect(published).toHaveBeenCalledTimes(1);
});

it('Tests that an already open matching offer restores its ID without another signature.', async () => {
  list.mockResolvedValue({ kind: 'listing', data: open });
  await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ kind: 'publishedOffer' });
  expect(nativeSign).not.toHaveBeenCalled();
  expect(published).not.toHaveBeenCalled();
  expect(JSON.parse(stored)).toMatchObject({ listed: true, offerId: id });
});

it('Tests that signing stops when the signed anchor differs from the reviewed one.', async () => {
  parseOffer.mockReturnValue({ ...offer, seller: [{ value_zat: 2001 }, { value_zat: 2999 }] });
  await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'invalid_native_response' });
  expect(published).not.toHaveBeenCalled();
});

it('Tests that a reorganization detected after signing blocks publication.', async () => {
  parseIntent.mockReturnValueOnce(accepted).mockReturnValueOnce({ ...accepted, scannedHash: 'ab'.repeat(32) });
  await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'DexStaleChain' });
  expect(published).not.toHaveBeenCalled();
});

it('Tests that a failed reservation blocks publication after signing.', async () => {
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('write failed'));
  await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ kind: 'error' });
  expect(published).not.toHaveBeenCalled();
});

it.each(['timeout', 'response', 'storage'])(
  'Tests that an uncertain publication reconciles through an exact offer lookup after %s.', async failure => {
    if (failure === 'timeout') published.mockRejectedValue(new Error('timeout'));
    if (failure === 'response') published.mockResolvedValue({ kind: 'publishedOffer', data: { ...open, id: 'ef'.repeat(32) } });
    if (failure === 'storage') published.mockImplementation(async () => {
      jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('disk full'));
      return { kind: 'publishedOffer', data: open };
    });
    await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'publication_unknown' });
    const pending = await loadSellerIntent(chain, 'wallet-a');
    if (!pending?.publicationPending) throw new Error('Missing pending publication');
    expect(pending.offerId).toBe(id);
    expect(stored).not.toContain('intent_txid');
    await expect(service().backend.signCate20DexOffer(args)).resolves.toMatchObject({ code: 'publication_unknown' });
    detail.mockResolvedValue({ kind: 'error', code: 'offer_not_found' });
    await expect(reconcileSellerOffer(chain, 'wallet-a', pending)).resolves.toEqual(pending);
    detail.mockResolvedValue({ kind: 'offerDetail', data: { ...open, offer: { ...offer, payout_zat: 6001 } } });
    await expect(reconcileSellerOffer(chain, 'wallet-a', pending)).resolves.toEqual(pending);
    detail.mockResolvedValue({ kind: 'offerDetail', data: open });
    await expect(reconcileSellerOffer(chain, 'wallet-a', pending)).resolves.toMatchObject({ listed: true, offerId: id });
    expect(JSON.parse(stored).publicationPending).toBeUndefined();
    expect(nativeSign).toHaveBeenCalledTimes(1);
    expect(published).toHaveBeenCalledTimes(1);
  },
);

it('Tests that confirmation rechecks the signed fill and submits only the reviewed transaction.', async () => {
  const { backend } = service();
  const preview = await review(backend);
  expect(Object.isFrozen(preview)).toBe(true);
  expect(preview).toMatchObject({ requiredCatemoto: '11000', feeCatemoto: '10000', changeCatemoto: '0' });
  expect(broadcast).not.toHaveBeenCalled();
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toEqual(receipt);
  expect(nativeFill).toHaveBeenCalledWith(buyArgs.source, JSON.stringify(accepted), JSON.stringify(offer));
  expect(fullOffer).toHaveBeenCalledTimes(2);
  expect(broadcast).toHaveBeenCalledWith(chain, id, buyer, preview.rawHex);
  expect(JSON.parse(purchase ?? '{}')).toMatchObject({ id, txid: completed.txid, uncertain: false });
  expect(purchase).not.toContain('rawHex');
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'fill_changed' });
  expect(broadcast).toHaveBeenCalledTimes(1);
});

it.each(['wallet', 'fee', 'funding', 'terms', 'signature', 'bytes', 'chain', 'address', 'copy'])(
  'Tests that a changed %s requires a new purchase review.', async change => {
    const { backend } = service();
    const preview = await review(backend);
    let request = buyArgs;
    if (change === 'wallet') backend.config.buyerWallet = () => ({ id: 'wallet-b', tip: 100 });
    if (change === 'chain') request = { ...buyArgs, chain: ChainNameEnum.catecashTestnetChainName };
    if (change === 'address') request = { ...buyArgs, source: sale.seller };
    if (change === 'fee') readSettings.mockResolvedValue({ dexTradeFeeCatemoto: '10000' });
    if (change === 'funding') parseFill.mockReturnValue({ ...completed, buyer: { ...buyer, vout: 3 } });
    if (change === 'bytes') parseFill.mockReturnValue({ ...completed, rawHex: 'baad' });
    if (change === 'terms') fullOffer.mockResolvedValue({ kind: 'signedOffer', data: { offer,
      intent: { ...accepted, amount: '10' } } });
    if (change === 'signature') fullOffer.mockResolvedValue({ kind: 'signedOffer', data: { intent: accepted,
      offer: { ...offer, seller: [{ value_zat: 2000, script_sig: [1] }, { value_zat: 3000 }] } } });
    const submitted = await backend.completeCate20DexFill(request, change === 'copy' ? { ...preview } : preview);
    expect(submitted.kind).toBe('error');
    expect(broadcast).not.toHaveBeenCalled();
  },
);

it.each(['timeout', 'response', 'txid', 'storage'])(
  'Tests that an uncertain purchase remains reserved when the %s fails.', async reason => {
    const { backend } = service();
    const preview = await review(backend);
    if (reason === 'timeout') broadcast.mockRejectedValue(new Error('timeout'));
    if (reason === 'response') broadcast.mockResolvedValue({ kind: 'error', code: 'invalid_response' });
    if (reason === 'txid') broadcast.mockResolvedValue({ kind: 'fillBroadcast', data: { id, txid: 'ee'.repeat(32) } });
    if (reason === 'storage') broadcast.mockImplementation(async () => {
      jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
      return receipt;
    });
    await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'broadcast_unknown' });
    expect(JSON.parse(purchase ?? '{}')).toMatchObject({ id, txid: completed.txid, uncertain: true });
    await expect(service().backend.previewCate20DexFill(buyArgs)).resolves.toMatchObject({ code: 'active_fill' });
    expect(broadcast).toHaveBeenCalledTimes(1);
  },
);

it('Tests that a fee setting changed during reservation prevents submission.', async () => {
  const { backend } = service();
  const preview = await review(backend);
  readSettings.mockResolvedValueOnce({}).mockResolvedValue({ dexTradeFeeCatemoto: '11000' });
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'fill_changed' });
  expect(purchase).toBeUndefined();
  expect(broadcast).not.toHaveBeenCalled();
});

it('Tests that a changed wallet while reserving funds blocks the fill request.', async () => {
  const { backend } = service();
  const preview = await review(backend);
  jest.mocked(AsyncStorage.setItem).mockImplementationOnce(async (_, saved) => {
    purchase = saved;
    backend.config.buyerWallet = () => ({ id: 'wallet-b', tip: 100 });
  });
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'fill_changed' });
  expect(purchase).toBeUndefined();
  expect(broadcast).not.toHaveBeenCalled();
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
  await expect(service().backend.previewCate20DexFill(buyArgs)).resolves.toEqual({
    kind: 'error', code,
  });
  expect(broadcast).not.toHaveBeenCalled();
});

it('rejects invalid native fill data before DEX submission', async () => {
  nativeFill.mockResolvedValue('{}');
  parseFill.mockReturnValue(undefined);
  await expect(service().backend.previewCate20DexFill(buyArgs)).resolves.toEqual({
    kind: 'error', code: 'invalid_native_response',
  });
  expect(broadcast).not.toHaveBeenCalled();
});

it('returns the DEX rejection code after a valid native fill', async () => {
  const { backend } = service();
  const preview = await review(backend);
  broadcast.mockResolvedValue({ kind: 'error', code: 'request_rejected', errorKey: 'cate20-dex.request-rejected' });
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toEqual({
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

it('requires completed wallet sync at the current node height for preview and confirmation', async () => {
  const { backend } = service();
  jest.mocked(RPCModule.syncCaughtUpInfo).mockResolvedValueOnce('{"caught_up":false}');
  await expect(backend.previewCate20DexFill(buyArgs)).resolves.toMatchObject({ code: 'DexStaleChain' });
  expect(nativeFill).not.toHaveBeenCalled();
  const preview = await review(backend);
  jest.mocked(RPCModule.getLatestBlockWalletInfo).mockResolvedValueOnce('{"height":99}');
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'DexStaleChain' });
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'fill_changed' });
  expect(broadcast).not.toHaveBeenCalled();
});

it('discards a reviewed input spent before confirmation', async () => {
  const { backend } = service();
  const preview = await review(backend);
  nativeFill.mockRejectedValueOnce(Object.assign(new Error('spent'), { code: 'DexSpentInput' }));
  await expect(backend.completeCate20DexFill(buyArgs, preview)).resolves.toMatchObject({ code: 'DexSpentInput' });
  expect(broadcast).not.toHaveBeenCalled();
});
