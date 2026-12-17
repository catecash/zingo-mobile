import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChainNameEnum } from '@app/AppState';
import RPCModule from '@app/RPCModule';
import { cate20Accounts } from '@app/services/cate20';
import { cate20DexNonceAccount, cate20DexSubmitIntent } from '@app/services/cate20Dex';
import { clearSellerIntent, loadSellerIntent, reserveSellerIntent, saveSellerIntent, sellerHash,
  sellerIntentKey } from '@app/services/cate20SellerStore';
import { TransactionService } from '@app/walletBackend/modules/TransactionService';

jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: { cate20DexPreviewIntent: jest.fn(), cate20DexValidateIntent: jest.fn(), cate20DexIntentTxid: jest.fn() },
}));
jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'), cate20Accounts: jest.fn(),
}));
jest.mock('@app/services/cate20Dex', () => ({ cate20DexNonceAccount: jest.fn(), cate20DexSubmitIntent: jest.fn() }));
jest.mock('@app/walletBackend/utils/syncBracket', () => ({ withSyncStopped: jest.fn() }));

const chain = ChainNameEnum.catecashDevnetChainName;
const walletId = 'seller-a';
const txid = 'ab'.repeat(32);
const intent = { seller: 'seller', ticker: 'CAT', amount: '1', nonce: '2', priceCatemoto: '3000',
  expiryHeight: 100, anchorCatemoto: '2000', txid, uncertain: true, tokenDecimals: 0 };
const terms = { chain, source: intent.seller, ticker: intent.ticker, amount: intent.amount,
  priceCatemoto: intent.priceCatemoto, expiryHeight: intent.expiryHeight, anchorCatemoto: intent.anchorCatemoto };
const signed = { ...intent, rawHex: 'deadbeef', fundingTxid: 'cd'.repeat(32), fundingVout: 2,
  feeCatemoto: '1000', requiredCatemoto: '3000', fundingCatemoto: '4000', changeCatemoto: '1000', anchorVout: 1 };
const account = { address: intent.seller, tip: 95, scannedHeight: 95, nextNonce: intent.nonce,
  tokens: [{ ticker: intent.ticker, amount: intent.amount, decimals: 0 }] };
const disk = new Map<string, string>();
const key = sellerIntentKey(chain, walletId);
const submit = jest.mocked(cate20DexSubmitIntent);
const store = jest.mocked(AsyncStorage);

test('Tests that a Catecash Testnet transparent address yields its seller account.', () => {
  expect(sellerHash('EMHKsQKxJbucJ4NBdJ9xZ9ZdDayLWutX19e')).toBe('42'.repeat(20));
});

test('Tests that a Catecash Mainnet transparent address yields its seller account.', () => {
  expect(sellerHash('CaWh9Tn12TbdnMSQA6Fc14Zv4A7MkXDdBYV'))
    .toBe('daa29a49ef1d139114b44c62eb4d664b6d3cfae5');
});

beforeEach(() => {
  jest.resetAllMocks();
  disk.clear();
  (store.getItem as jest.Mock).mockImplementation(async (name: string) => disk.get(name));
  store.setItem.mockImplementation(async (name, payload) => { disk.set(name, payload); });
  store.removeItem.mockImplementation(async name => { disk.delete(name); });
  (cate20Accounts as jest.Mock).mockResolvedValue([account]);
  (cate20DexNonceAccount as jest.Mock).mockResolvedValue(account);
  jest.mocked(RPCModule.cate20DexPreviewIntent).mockResolvedValue(JSON.stringify({ kind: 'preview', preview: signed }));
  jest.mocked(RPCModule.cate20DexValidateIntent).mockResolvedValue('valid');
  jest.mocked(RPCModule.cate20DexIntentTxid).mockResolvedValue(txid);
  submit.mockResolvedValue({ kind: 'submitted', txid });
});

async function confirm() {
  const wallet = new TransactionService({
    sellerWallet: () => ({ id: walletId, tip: 95 }), server: { chainName: chain }, readOnly: false,
  } as never, {} as never);
  const prepared = await wallet.previewCate20DexIntent(terms);
  if (prepared.kind === 'error') throw new Error(prepared.code);
  return wallet.createCate20DexIntent(terms, prepared.preview);
}

it('Tests that storage isolates wallet and network records when the seller switches wallets.', async () => {
  await reserveSellerIntent(chain, walletId, signed);
  expect(JSON.parse(disk.get(key) ?? '{}')).toEqual(intent);
  await expect(loadSellerIntent(chain, 'seller-b')).resolves.toBeUndefined();
  await expect(loadSellerIntent(ChainNameEnum.catecashTestnetChainName, walletId)).resolves.toBeUndefined();
  await expect(loadSellerIntent(chain, walletId)).resolves.toEqual(intent);
});

it('Tests that one request reserves the wallet when confirmations overlap.', async () => {
  const attempts = await Promise.all([confirm(), confirm()]);
  expect(attempts).toContainEqual({ kind: 'error', code: 'active_intent' });
  expect(attempts).toContainEqual({ kind: 'submitted', txid });
  expect(submit).toHaveBeenCalledTimes(1);
});

it('Tests that the seller can recover the native transaction ID when the app exits during POST.', async () => {
  let beforePost: string | undefined;
  submit.mockImplementation(async () => {
    beforePost = disk.get(key);
    return { kind: 'submitted', txid };
  });
  await expect(confirm()).resolves.toEqual({ kind: 'submitted', txid });
  expect(RPCModule.cate20DexIntentTxid).toHaveBeenCalledWith(signed.rawHex);
  expect(JSON.parse(beforePost ?? '{}')).toEqual(intent);
  await expect(loadSellerIntent(chain, walletId)).resolves.toEqual({ ...intent, uncertain: false });
});

it.each(['unknown', 'mismatch', 'timeout', 'write'])(
  'Tests that a fresh wallet instance blocks retries when the broadcast outcome is uncertain (%s).', async reason => {
    if (reason === 'unknown') submit.mockResolvedValue({ kind: 'error', code: 'broadcast_unknown' });
    if (reason === 'mismatch') submit.mockResolvedValue({ kind: 'submitted', txid: 'fe'.repeat(32) });
    if (reason === 'timeout') submit.mockRejectedValue(new Error('timeout'));
    if (reason === 'write') submit.mockImplementation(async () => {
      store.setItem.mockRejectedValueOnce(new Error('full'));
      return { kind: 'submitted', txid };
    });
    await expect(confirm()).resolves.toEqual({ kind: 'error', code: 'broadcast_unknown' });
    await expect(loadSellerIntent(chain, walletId)).resolves.toEqual(intent);
    await expect(confirm()).resolves.toEqual({ kind: 'error', code: 'active_intent' });
    expect(submit).toHaveBeenCalledTimes(1);
  },
);

it.each(['malformed', 'read', 'write', 'txid'])(
  'Tests that POST is blocked when the intent cannot be safely recorded (%s).', async reason => {
    if (reason === 'malformed') disk.set(key, '{}');
    if (reason === 'read') store.getItem.mockRejectedValueOnce(new Error('locked'));
    if (reason === 'write') store.setItem.mockRejectedValueOnce(new Error('full'));
    if (reason === 'txid') jest.mocked(RPCModule.cate20DexIntentTxid).mockResolvedValue('bad');
    await expect(confirm()).resolves.toMatchObject({ kind: 'error' });
    expect(submit).not.toHaveBeenCalled();
  },
);

it('Tests that a rejected broadcast releases the reservation when the DEX returns a definite error.', async () => {
  submit.mockResolvedValue({ kind: 'error', code: 'node_rejected' });
  await expect(confirm()).resolves.toEqual({ kind: 'error', code: 'node_rejected' });
  await expect(loadSellerIntent(chain, walletId)).resolves.toBeUndefined();
});

it('Tests that an open listing survives a reload when the status is saved.', async () => {
  await reserveSellerIntent(chain, walletId, intent);
  const listed = { ...intent, uncertain: false, listed: true };
  await saveSellerIntent(chain, walletId, listed);
  await expect(loadSellerIntent(chain, walletId)).resolves.toEqual(listed);
  await expect(saveSellerIntent(chain, walletId, { ...intent, listed: false })).rejects.toThrow();
  disk.set(key, JSON.stringify({ ...intent, listed: 'no' }));
  await expect(loadSellerIntent(chain, walletId)).rejects.toThrow();
});

it('Tests that late updates leave a new transaction intact when the earlier monitor finishes.', async () => {
  await reserveSellerIntent(chain, walletId, intent);
  await clearSellerIntent(chain, walletId, intent);
  const next = { ...intent, txid: 'cd'.repeat(32) };
  await reserveSellerIntent(chain, walletId, next);
  await clearSellerIntent(chain, walletId, intent);
  await expect(saveSellerIntent(chain, walletId, intent)).rejects.toThrow();
  await expect(loadSellerIntent(chain, walletId)).resolves.toEqual(next);
});
