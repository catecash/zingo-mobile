import AsyncStorage from '@react-native-async-storage/async-storage';
import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2.js';
import { cate20DexOfferDetails } from './cate20Dex';
import type { Cate20DexOfferDetail, Cate20DexSignedIntentOffer } from './cate20Dex';
import type { Cate20Intent } from './cate20';
import type { ChainNameEnum } from '@app/AppState';
import { validIntentAnchor, validIntentNonce, validIntentTerms } from '@app/walletBackend/types/Cate20DexIntentPreview';
import type { Cate20DexIntentPreview } from '@app/walletBackend/types/Cate20DexIntentPreview';

export type SellerIntent = Pick<Cate20DexIntentPreview,
  'seller' | 'ticker' | 'amount' | 'priceCatemoto' | 'nonce' | 'expiryHeight' | 'anchorCatemoto'> &
  Readonly<{ txid: string; uncertain: boolean; listed?: boolean; tokenDecimals?: number;
    offerId?: string; publicationPending?: true; offerHash?: string }>;

export function sellerHash(address: string) {
  if (address.length !== 35) return undefined;
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let encoded = 0n;
  for (const char of address) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return undefined;
    encoded = encoded * 58n + BigInt(digit);
  }
  const hex = encoded.toString(16).padStart(52, '0');
  if (hex.length !== 52 || (!hex.startsWith('1fc0') && !hex.startsWith('0784'))) return undefined;
  const checksum = sha256(sha256(Buffer.from(hex.slice(0, 44), 'hex')));
  return Buffer.from(checksum.subarray(0, 4)).toString('hex') === hex.slice(44) ? hex.slice(4, 44) : undefined;
}

export function matchesSellerTerms(sale: SellerIntent, seller: string, intent: Cate20Intent) {
  return intent.txid === sale.txid && intent.id === `${sale.txid}:1` && intent.anchorVout === 1 &&
    intent.seller === seller && intent.ticker === sale.ticker && intent.amount === sale.amount &&
    intent.nonce === sale.nonce && intent.priceCatemoto === sale.priceCatemoto && intent.expiryHeight === sale.expiryHeight;
}

export function matchesSellerIntent(sale: SellerIntent, ready: Cate20Intent) {
  const seller = sellerHash(sale.seller);
  return !!seller && ready.status === 'accepted' && matchesSellerTerms(sale, seller, ready);
}

export function sellerOfferHash(offer: Cate20DexSignedIntentOffer) {
  const coins = offer.seller.map(coin => [coin.txid, coin.vout, coin.value_zat, coin.pubkey, coin.script_sig]);
  const bytes = JSON.stringify([coins, offer.intent_txid, offer.intent_record, offer.fill_record,
    offer.payout_zat, offer.expiry_height]);
  return Buffer.from(sha256(Buffer.from(bytes, 'utf8'))).toString('hex');
}

export function sellerOfferMatches(sale: SellerIntent, row: Cate20DexOfferDetail) {
  return row.status !== 'awaiting_signature' && !!row.offer && row.id === sale.txid &&
    (!sale.offerId || row.id === sale.offerId) && row.seller === row.intent.seller &&
    matchesSellerIntent(sale, row.intent) && String(row.offer.seller[0].value_zat) === sale.anchorCatemoto &&
    (!sale.offerHash || sale.offerHash === sellerOfferHash(row.offer));
}

export function sellerIntentKey(chain: ChainNameEnum, walletId: string) {
  if (!chain || !walletId) throw new Error('Missing seller wallet scope');
  return `cate20:seller:v1:${chain}:${walletId}`;
}

function isIntent(intent: unknown): intent is SellerIntent {
  if (!intent || typeof intent !== 'object' || !('txid' in intent)) return false;
  return validIntentTerms(intent) && validIntentAnchor(intent.anchorCatemoto) &&
    validIntentNonce(intent.nonce) && typeof intent.txid === 'string' && /^[0-9a-f]{64}$/.test(intent.txid) &&
    typeof intent.seller === 'string' && /^\S+$/.test(intent.seller) && typeof intent.uncertain === 'boolean' &&
    (intent.tokenDecimals === undefined || (typeof intent.tokenDecimals === 'number' &&
      Number.isInteger(intent.tokenDecimals) && intent.tokenDecimals >= 0 && intent.tokenDecimals <= 18)) &&
    (intent.listed === undefined || intent.listed === true) &&
    (intent.offerId === undefined || intent.offerId === intent.txid) &&
    (intent.offerHash === undefined || (typeof intent.offerHash === 'string' && /^[0-9a-f]{64}$/.test(intent.offerHash))) &&
    (intent.publicationPending === undefined || (intent.publicationPending === true &&
      !intent.listed && !!intent.offerHash && !!intent.offerId));
}

function encode(intent: SellerIntent) {
  if (!isIntent(intent)) throw new Error('Invalid seller intent');
  const { seller, ticker, amount, priceCatemoto, nonce, expiryHeight, anchorCatemoto, txid, uncertain, listed } = intent;
  const { tokenDecimals, offerId, publicationPending, offerHash } = intent;
  return JSON.stringify({ seller, ticker, amount, priceCatemoto, nonce, expiryHeight, anchorCatemoto, txid, uncertain,
    listed, tokenDecimals, offerId, publicationPending, offerHash });
}

async function read(key: string) {
  const stored = (await AsyncStorage.getItem(key)) ?? undefined;
  if (stored === undefined) return undefined;
  const intent: unknown = JSON.parse(stored);
  if (!isIntent(intent)) throw new Error('Invalid stored seller intent');
  return intent;
}

let queue: Promise<unknown> = Promise.resolve();

function serial<T>(operation: () => Promise<T>) {
  const pending = queue.then(operation, operation);
  queue = pending;
  return pending;
}

export function loadSellerIntent(chain: ChainNameEnum, walletId: string) {
  return serial(() => read(sellerIntentKey(chain, walletId)));
}

export function reserveSellerIntent(chain: ChainNameEnum, walletId: string, intent: SellerIntent) {
  return serial(async () => {
    const key = sellerIntentKey(chain, walletId);
    if (await read(key)) return false;
    await AsyncStorage.setItem(key, encode({ ...intent, uncertain: true }));
    return true;
  });
}

export function saveSellerIntent(chain: ChainNameEnum, walletId: string, intent: SellerIntent) {
  return serial(async () => {
    const key = sellerIntentKey(chain, walletId);
    const current = await read(key);
    if (current && current.txid !== intent.txid) throw new Error('Another seller intent is active');
    await AsyncStorage.setItem(key, encode(intent));
  });
}

const signing = new Set<string>();

export async function withSellerListing<T>(
  chain: ChainNameEnum, walletId: string, action: () => Promise<T>,
): Promise<T | undefined> {
  const key = sellerIntentKey(chain, walletId);
  if (signing.has(key)) return undefined;
  signing.add(key);
  try {
    return await action();
  } finally {
    signing.delete(key);
  }
}

export function replaceSellerIntent(
  chain: ChainNameEnum, walletId: string, previous: SellerIntent, next: SellerIntent,
) {
  return serial(async () => {
    const key = sellerIntentKey(chain, walletId);
    const current = await read(key);
    if (!current || encode(current) !== encode(previous) || previous.txid !== next.txid)
      throw new Error('Seller intent changed');
    await AsyncStorage.setItem(key, encode(next));
  });
}

export async function reconcileSellerOffer(
  chain: ChainNameEnum, walletId: string, sale: SellerIntent, signal?: AbortSignal,
): Promise<SellerIntent> {
  const key = sellerIntentKey(chain, walletId);
  if (!sale.publicationPending || !sale.offerId || signing.has(key) || signal?.aborted) return sale;
  const detail = await cate20DexOfferDetails(chain, sale.offerId, signal);
  if (signal?.aborted || detail.kind === 'error' || signing.has(key)) return sale;
  const row = detail.data;
  if (row.id !== sale.txid || !matchesSellerIntent(sale, row.intent)) return sale;
  let next: SellerIntent;
  if (row.status === 'awaiting_signature') {
    next = { ...sale, publicationPending: undefined, offerId: undefined, offerHash: undefined };
  } else {
    if (!sellerOfferMatches(sale, row)) return sale;
    next = { ...sale, publicationPending: undefined, listed: true, uncertain: false };
  }
  await replaceSellerIntent(chain, walletId, sale, next);
  return next;
}

export function clearSellerIntent(chain: ChainNameEnum, walletId: string, intent: SellerIntent) {
  return serial(async () => {
    const key = sellerIntentKey(chain, walletId);
    const current = await read(key);
    if (current?.txid === intent.txid) await AsyncStorage.removeItem(key);
  });
}
