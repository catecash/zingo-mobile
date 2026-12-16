import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChainNameEnum } from '@app/AppState';
import { validIntentNonce, validIntentTerms } from '@app/walletBackend/types/Cate20DexIntentPreview';

export type BuyerFill = Readonly<{
  id: string;
  txid: string;
  buyer: string;
  seller: string;
  ticker: string;
  amount: string;
  priceCatemoto: string;
  nonce: string;
  expiryHeight: number;
  uncertain: boolean;
  offerHash?: string;
  tokenDecimals?: number;
  feeCatemoto?: string;
}>;

export function buyerFillKey(chain: ChainNameEnum, walletId: string) {
  if (!chain || !walletId) throw new Error('Missing buyer wallet scope');
  return `cate20:buyer:v1:${chain}:${walletId}`;
}

const hash = (hex: unknown) => typeof hex === 'string' && /^[0-9a-f]{64}$/.test(hex);
const account = (hex: unknown) => typeof hex === 'string' && /^[0-9a-f]{40}$/.test(hex);

function validFill(fill: unknown): fill is BuyerFill {
  if (!fill || typeof fill !== 'object' || !('id' in fill)) return false;
  return validIntentTerms(fill) && validIntentNonce(fill.nonce) &&
    hash(fill.id) && hash(fill.txid) && fill.id !== fill.txid &&
    account(fill.buyer) && account(fill.seller) && fill.buyer !== fill.seller &&
    typeof fill.uncertain === 'boolean' && (fill.offerHash === undefined || hash(fill.offerHash)) &&
    (fill.feeCatemoto === undefined || (validIntentNonce(fill.feeCatemoto) && fill.feeCatemoto !== '0')) &&
    (fill.tokenDecimals === undefined || (typeof fill.tokenDecimals === 'number' &&
      Number.isInteger(fill.tokenDecimals) && fill.tokenDecimals >= 0 && fill.tokenDecimals <= 18));
}

function encode(fill: BuyerFill) {
  if (!validFill(fill)) throw new Error('Invalid buyer fill');
  const { id, txid, buyer, seller, ticker, amount, priceCatemoto, nonce, expiryHeight, uncertain,
    offerHash, tokenDecimals, feeCatemoto } = fill;
  return JSON.stringify({ id, txid, buyer, seller, ticker, amount, priceCatemoto, nonce, expiryHeight,
    uncertain, offerHash, tokenDecimals, feeCatemoto });
}

async function read(key: string) {
  const stored = await AsyncStorage.getItem(key);
  if (stored == null) return undefined;
  const fill: unknown = JSON.parse(stored);
  if (!validFill(fill)) throw new Error('Invalid stored buyer fill');
  return fill;
}

let queue: Promise<unknown> = Promise.resolve();

function serial<T>(operation: () => Promise<T>) {
  const pending = queue.then(operation, operation);
  queue = pending;
  return pending;
}

export function loadBuyerFill(chain: ChainNameEnum, walletId: string) {
  return serial(() => read(buyerFillKey(chain, walletId)));
}

export function reserveBuyerFill(chain: ChainNameEnum, walletId: string, fill: BuyerFill) {
  return serial(async () => {
    const key = buyerFillKey(chain, walletId);
    if (await read(key)) return false;
    await AsyncStorage.setItem(key, encode({ ...fill, uncertain: true }));
    return true;
  });
}

export function saveBuyerFill(chain: ChainNameEnum, walletId: string, fill: BuyerFill) {
  return serial(async () => {
    const key = buyerFillKey(chain, walletId);
    const current = await read(key);
    if (!current || encode(current) !== encode({ ...fill, uncertain: current.uncertain }))
      throw new Error('Buyer fill changed');
    await AsyncStorage.setItem(key, encode(fill));
  });
}

export function clearBuyerFill(chain: ChainNameEnum, walletId: string, fill: BuyerFill) {
  return serial(async () => {
    const key = buyerFillKey(chain, walletId);
    const current = await read(key);
    if (current?.id === fill.id && current.txid === fill.txid) await AsyncStorage.removeItem(key);
  });
}

export function forgetBuyerFill(chain: ChainNameEnum, walletId: string) {
  return serial(() => AsyncStorage.removeItem(buyerFillKey(chain, walletId)));
}
