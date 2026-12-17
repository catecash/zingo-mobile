jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: { cate20DexIntentTxid: jest.fn(), cate20DexBuildIntent: jest.fn(), cate20DexPreviewIntent: jest.fn(), cate20DexValidateIntent: jest.fn() },
}));
jest.mock('@app/services/cate20', () => ({
  ...jest.requireActual('@app/services/cate20'), cate20Accounts: jest.fn(),
}));
jest.mock('@app/services/cate20Dex', () => ({
  cate20DexNonceAccount: jest.fn(),
  cate20DexSubmitIntent: jest.fn(),
}));
jest.mock('@app/walletBackend/utils/syncBracket', () => ({
  withSyncStopped: (run: () => Promise<unknown>) => run(),
}));

import { ChainNameEnum } from '@app/AppState';
import RPCModule from '@app/RPCModule';
import { cate20Accounts } from '@app/services/cate20';
import { cate20DexNonceAccount, cate20DexSubmitIntent } from '@app/services/cate20Dex';
import { TransactionService } from '@app/walletBackend/modules/TransactionService';

const native = RPCModule.cate20DexBuildIntent as jest.Mock;
const nonce = cate20DexNonceAccount as jest.Mock;
const submit = cate20DexSubmitIntent as jest.Mock;
const terms = {
  chain: ChainNameEnum.catecashDevnetChainName,
  source: 'seller',
  ticker: 'CAT',
  amount: '1',
  priceCatemoto: '3000',
  expiryHeight: 100,
  anchorCatemoto: '2000',
};

function service(): TransactionService {
  const config = { sellerWallet: () => ({ id: 'wallet-a', tip: 90 }),
    keepAwake: jest.fn(), server: { chainName: terms.chain }, readOnly: false };
  const sync = { clearTimers: jest.fn(), configure: jest.fn() };
  return new TransactionService(config as never, sync as never);
}

beforeEach(() => {
  jest.resetAllMocks();
  validate.mockResolvedValue('valid');
  (RPCModule.cate20DexIntentTxid as jest.Mock).mockResolvedValue('a'.repeat(64));
  nonce.mockResolvedValue(fresh);
  accounts.mockResolvedValue([fresh]);
});

const validate = RPCModule.cate20DexValidateIntent as jest.Mock;
const accounts = cate20Accounts as jest.Mock;
const fresh = { address: terms.source, tip: 95, scannedHeight: 95, nextNonce: '2',
  tokens: [{ ticker: 'CAT', amount: '1', decimals: 0 }] };

async function prepare(wallet: TransactionService) {
  previewNative.mockResolvedValue(JSON.stringify({ kind: 'preview', preview: signed }));
  const result = await wallet.previewCate20DexIntent(terms);
  if (result.kind === 'error') throw new Error(result.code);
  return result.preview;
}

it.each<[Partial<typeof fresh>, string]>([
  [{ nextNonce: '3' }, 'stale_nonce'],
  [{ scannedHeight: 94 }, 'relay_stale'],
  [{ scannedHeight: 88, tip: 88 }, 'relay_stale'],
  [{ scannedHeight: 100, tip: 100 }, 'intent_expired'],
  [{ tokens: [] }, 'insufficient_token_balance'],
  [{ tokens: [{ ticker: 'CAT', amount: '0', decimals: 0 }] }, 'insufficient_token_balance'],
])('Tests that submission consumes the preview when account data changes to %j', async (change, code) => {
  const wallet = service();
  const preview = await prepare(wallet);
  accounts.mockResolvedValue([{ ...fresh, ...change }]);
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toEqual({ kind: 'error', code });
  expect(accounts).toHaveBeenCalledWith(terms.chain, [terms.source]);
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toMatchObject({ code: 'intent_transaction_mismatch' });
  expect(submit).not.toHaveBeenCalled();
});

it('Tests that a wallet switch during account refresh cancels submission', async () => {
  const wallet = service();
  const preview = await prepare(wallet);
  accounts.mockImplementation(async () => {
    wallet.config.sellerWallet = () => ({ id: 'wallet-b', tip: 90 });
    return [fresh];
  });
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toMatchObject({ code: 'invalid_seller' });
  expect(submit).not.toHaveBeenCalled();
});

it.each([
  ['fee_changed', 'intent_fee_invalid'], ['input_unavailable', 'seller_funding_invalid'],
  ['invalid_terms', 'DexInvalidTerms'], ['stale_wallet_data', 'DexStaleChain'],
  ['intent_expired', 'intent_expired'], ['unexpected', 'invalid_response'],
])('Blocks submission on native validation status %s', async (status, code) => {
  const wallet = service();
  const preview = await prepare(wallet);
  validate.mockResolvedValue(status);
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toEqual({ kind: 'error', code });
  expect(submit).not.toHaveBeenCalled();
});

it('Requires review when the signed transaction expires before the sale', async () => {
  const wallet = service();
  const preview = await prepare(wallet);
  validate.mockResolvedValue('transaction_expired');
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toEqual({
    kind: 'refresh', reason: 'transaction_expired',
  });
  expect(submit).not.toHaveBeenCalled();
});

it('Blocks a wallet switch while native validation is pending', async () => {
  const wallet = service();
  const preview = await prepare(wallet);
  validate.mockImplementation(async () => {
    wallet.config.sellerWallet = () => ({ id: 'wallet-b', tip: 95 });
    return 'valid';
  });
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toMatchObject({ code: 'invalid_seller' });
  expect(submit).not.toHaveBeenCalled();
});

it('Blocks submission if the native check fails', async () => {
  const wallet = service();
  const preview = await prepare(wallet);
  validate.mockRejectedValue(new Error('validation failed'));
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toMatchObject({ code: 'invalid_response' });
  expect(submit).not.toHaveBeenCalled();
});

it('Tests that the wallet keeps the derived ID when the DEX returns a different transaction.', async () => {
  const wallet = service();
  const preview = await prepare(wallet);
  submit.mockResolvedValue({ kind: 'submitted', txid: 'b'.repeat(64) });
  await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toEqual({ kind: 'error', code: 'broadcast_unknown' });
  expect(RPCModule.cate20DexIntentTxid).toHaveBeenCalledWith(preview.rawHex);
  expect(submit).toHaveBeenCalledTimes(1);
});

it('Tests that simultaneous taps can only submit one signed intent', async () => {
  const wallet = service();
  const preview = await prepare(wallet);
  submit.mockResolvedValue({ kind: 'submitted', txid: 'a'.repeat(64) });
  const attempts = await Promise.all([wallet.createCate20DexIntent(terms, preview),
    wallet.createCate20DexIntent(terms, preview)]);
  expect(attempts.map(attempt => attempt.kind)).toEqual(['submitted', 'error']);
  expect(submit).toHaveBeenCalledTimes(1);
});

it.each(['seller_funding_invalid', 'broadcast_unknown', 'node_rejected', 'active_intent'])(
  'Tests that the reviewed transaction is retired when the DEX returns %s', async code => {
    const wallet = service();
    const preview = await prepare(wallet);
    submit.mockResolvedValue({ kind: 'error', code });
    await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toEqual({ kind: 'error', code });
    await expect(wallet.createCate20DexIntent(terms, preview)).resolves.toMatchObject({ code: 'intent_transaction_mismatch' });
    expect(submit).toHaveBeenCalledTimes(1);
  },
);

const previewNative = RPCModule.cate20DexPreviewIntent as jest.Mock;
const signed = {
  seller: terms.source, ticker: terms.ticker, amount: terms.amount, nonce: '2',
  priceCatemoto: terms.priceCatemoto, expiryHeight: terms.expiryHeight,
  anchorCatemoto: terms.anchorCatemoto, anchorVout: 1, rawHex: 'abcd',
  feeCatemoto: '1000', requiredCatemoto: '3000', fundingCatemoto: '4000',
  fundingTxid: 'ab'.repeat(32), fundingVout: 0, changeCatemoto: '1000',
};

it('Tests that preview signs once and submission reuses the reviewed bytes when terms match', async () => {
  const wallet = service();
  previewNative.mockResolvedValue(JSON.stringify({ kind: 'preview', preview: signed }));
  const result = await wallet.previewCate20DexIntent(terms);
  expect(result).toEqual({ kind: 'preview', preview: signed });
  expect(nonce).toHaveBeenCalledWith(terms.chain, terms.source);
  expect(previewNative).toHaveBeenCalledWith('seller', 'CAT', '1', '2', '3000', 100, '2000');
  expect(submit).not.toHaveBeenCalled();
  if (result.kind !== 'preview') throw new Error(result.code);
  expect(Object.isFrozen(result.preview)).toBe(true);
  submit.mockResolvedValue({ kind: 'submitted', txid: 'a'.repeat(64) });
  await expect(wallet.createCate20DexIntent(terms, result.preview)).resolves.toEqual({
    kind: 'submitted', txid: 'a'.repeat(64),
  });
  expect(validate).toHaveBeenCalledWith(JSON.stringify(result.preview), fresh.tip);
  expect(submit).toHaveBeenCalledWith(terms.chain, 'seller', {
    ticker: 'CAT', amount: '1', nonce: '2', priceCatemoto: '3000', expiryHeight: '100',
  }, '2000', 'abcd');
  await expect(wallet.createCate20DexIntent(terms, result.preview)).resolves.toEqual({
    kind: 'error', code: 'intent_transaction_mismatch',
  });
  expect(nonce).toHaveBeenCalledTimes(1);
  expect(previewNative).toHaveBeenCalledTimes(1);
  expect(native).not.toHaveBeenCalled();
  expect(submit).toHaveBeenCalledTimes(1);
});

it('Tests that submission rejects a changed request or a copied preview when review ends', async () => {
  const wallet = service();
  previewNative.mockResolvedValue(JSON.stringify({ kind: 'preview', preview: signed }));
  const result = await wallet.previewCate20DexIntent(terms);
  if (result.kind !== 'preview') throw new Error(result.code);
  const mismatch = { kind: 'error', code: 'intent_transaction_mismatch' };
  await expect(wallet.createCate20DexIntent({ ...terms, amount: '9' }, result.preview)).resolves.toEqual(mismatch);
  await expect(wallet.createCate20DexIntent(terms, { ...result.preview, rawHex: 'ff' })).resolves.toEqual(mismatch);
  expect(submit).not.toHaveBeenCalled();
});

it.each([
  { seller: 'other' }, { ticker: 'DOG' }, { amount: '2' }, { nonce: '3' },
  { priceCatemoto: '3001' }, { expiryHeight: 101 },
  { anchorCatemoto: '3000', requiredCatemoto: '4000', changeCatemoto: '0' },
])('Tests that preview rejects mismatched terms when native returns %j', async fields => {
  previewNative.mockResolvedValue(JSON.stringify({ kind: 'preview', preview: { ...signed, ...fields } }));
  await expect(service().previewCate20DexIntent(terms)).resolves.toEqual({
    kind: 'error', code: 'intent_transaction_mismatch',
  });
  expect(submit).not.toHaveBeenCalled();
});

it.each(['{', '{}', JSON.stringify(signed),
  JSON.stringify({ kind: 'preview', preview: { ...signed, requiredCatemoto: '1' } }),
  JSON.stringify({ kind: 'error', code: 'unknown' }),
  JSON.stringify({ kind: 'error', code: 'invalid_terms', preview: signed }),
  JSON.stringify({ kind: 'preview', code: 'invalid_terms' }),
  JSON.stringify({ kind: 'unexpected', preview: signed }),
])(
  'Tests that preview rejects malformed data when native returns %s', async json => {
    previewNative.mockResolvedValue(json);
    await expect(service().previewCate20DexIntent(terms)).resolves.toEqual({
      kind: 'error', code: 'invalid_preview',
    });
    expect(submit).not.toHaveBeenCalled();
  },
);

it.each<[Partial<typeof terms>, string]>([
  [{ chain: ChainNameEnum.noneChainName }, 'wrong_network'],
  [{ source: ' ' }, 'invalid_terms'], [{ ticker: 'cat' }, 'invalid_terms'],
  [{ amount: '0' }, 'invalid_terms'], [{ amount: '1.5' }, 'invalid_terms'],
  [{ priceCatemoto: '18446744073709551616' }, 'invalid_terms'],
  [{ expiryHeight: 0x100000000 }, 'invalid_terms'], [{ anchorCatemoto: '999' }, 'invalid_terms'],
])('Tests that preview stops before nonce lookup when the request contains %j', async (fields, code) => {
  await expect(service().previewCate20DexIntent({ ...terms, ...fields })).resolves.toEqual({ kind: 'error', code });
  expect(nonce).not.toHaveBeenCalled();
  expect(previewNative).not.toHaveBeenCalled();
});

it.each(['relay_stale', 'dex_unavailable', 'invalid_response'])(
  'Tests that preview stops before signing when nonce lookup reports %s', async code => {
    if (code === 'invalid_response') nonce.mockResolvedValue({ ...fresh, nextNonce: '-1' });
    else nonce.mockRejectedValue({ code });
    await expect(service().previewCate20DexIntent(terms)).resolves.toEqual({ kind: 'error', code });
    expect(previewNative).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  },
);

it.each([
  [{ tip: 89, scannedHeight: 89 }, 'relay_stale'],
  [{ tip: 100, scannedHeight: 100 }, 'intent_expired'],
  [{ tokens: [] }, 'token_unavailable'],
  [{ tokens: [{ ...fresh.tokens[0], decimals: 2 }] }, 'decimals_changed'],
  [{ tokens: [{ ...fresh.tokens[0], amount: '1' }] }, 'insufficient_token_balance'],
] as const)('Tests that signing stops when nonce lookup finds %s.', async (change, code) => {
  nonce.mockResolvedValue({ ...fresh, ...change });
  await expect(service().previewCate20DexIntent({ ...terms, amount: '2', tokenDecimals: 0 }))
    .resolves.toEqual({ kind: 'error', code });
  expect(previewNative).not.toHaveBeenCalled();
});

it('Tests that signing stops when the wallet changes during nonce lookup.', async () => {
  const wallet = service();
  nonce.mockImplementation(async () => {
    wallet.config.sellerWallet = () => ({ id: 'wallet-b', tip: 90 });
    return fresh;
  });
  await expect(wallet.previewCate20DexIntent(terms)).resolves.toMatchObject({ code: 'invalid_seller' });
  expect(previewNative).not.toHaveBeenCalled();
});

it.each(['invalid_terms', 'stale_wallet_data', 'insufficient_funds'])(
  'Tests that a tagged %s response stops preview before submission', async code => {
    const failure = { kind: 'error', code };
    previewNative.mockResolvedValue(JSON.stringify(failure));
    await expect(service().previewCate20DexIntent(terms)).resolves.toEqual(failure);
    expect(submit).not.toHaveBeenCalled();
  },
);

it('Tests that unexpected native failures hide diagnostic text when signing fails', async () => {
  previewNative.mockRejectedValue(new Error('native diagnostic'));
  await expect(service().previewCate20DexIntent(terms)).resolves.toEqual({
    kind: 'error', code: 'signing_failed',
  });
  expect(submit).not.toHaveBeenCalled();
});

it('Tests that preview preserves the native error when funding is insufficient', async () => {
  previewNative.mockRejectedValue(Object.assign(new Error('insufficient funds'), { code: 'DexInsufficientFunds' }));
  await expect(service().previewCate20DexIntent(terms)).resolves.toEqual({
    kind: 'error', code: 'insufficient_funds',
  });
  expect(submit).not.toHaveBeenCalled();
});
