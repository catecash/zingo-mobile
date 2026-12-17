import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ChainNameEnum } from '@app/AppState';
import type { ErrorKeyed } from '@app/AppState/types/Result';
import { cate20Accounts, cate20DexEndpoint, cate20DexNetwork, cate20Intent, parseCate20Intent } from './cate20';
import type { Cate20DexNetwork, Cate20Intent } from './cate20';

export type Cate20DexRawResponse = {
  httpStatus: number;
  body: unknown;
};

export const CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO = '2000';

const intentNetworkTag: Record<Cate20DexNetwork, string> = {
  devnet: '01', testnet: '02', mainnet: '03',
};

export type Cate20DexIntentTerms = {
  ticker: string;
  amount: string;
  nonce: string;
  priceCatemoto: string;
  expiryHeight: string;
};

export async function cate20DexNonceAccount(chain: ChainNameEnum, source: string) {
  const [account] = await cate20Accounts(chain, [source]);
  if (account.scannedHeight !== account.tip)
    throw Object.assign(new Error('relay_stale'), { code: 'relay_stale' });
  return account;
}

export async function cate20DexNextNonce(chain: ChainNameEnum, source: string): Promise<string> {
  return (await cate20DexNonceAccount(chain, source)).nextNonce;
}

export type Cate20DexIntentSubmissionResult =
  | { kind: 'submitted'; txid: string }
  | { kind: 'error'; code: Cate20DexIntentSubmissionErrorCode };

export type Cate20DexIntentSubmissionErrorCode =
  | 'invalid_intent_request' | 'invalid_intent_terms' | 'invalid_anchor'
  | 'stale_nonce' | 'insufficient_token_balance' | 'active_intent' | 'invalid_seller' | 'invalid_seller_signature'
  | 'intent_expired' | 'intent_transaction_mismatch' | 'seller_funding_invalid'
  | 'intent_fee_invalid' | 'relay_stale' | 'node_unavailable'
  | 'wrong_network' | 'node_rejected' | 'broadcast_unknown'
  | 'request_rejected' | 'invalid_response' | 'dex_unavailable';

const intentSubmissionCodes: ReadonlySet<string> = new Set([
  'invalid_intent_request', 'invalid_intent_terms', 'invalid_anchor',
  'stale_nonce', 'active_intent', 'invalid_seller', 'invalid_seller_signature',
  'intent_expired', 'intent_transaction_mismatch', 'seller_funding_invalid',
  'intent_fee_invalid', 'relay_stale', 'node_unavailable', 'wrong_network',
  'node_rejected', 'broadcast_unknown', 'request_rejected',
]);
const isIntentSubmissionCode = (code: string): code is Cate20DexIntentSubmissionErrorCode =>
  intentSubmissionCodes.has(code);

export async function cate20DexSubmitIntent(
  chain: ChainNameEnum,
  source: string,
  terms: Cate20DexIntentTerms,
  anchorCatemoto: string,
  rawHex: string,
): Promise<Cate20DexIntentSubmissionResult> {
  let response: Cate20DexRawResponse;
  try {
    response = await cate20DexRequest(chain, '/intents', 'POST', {
      source, terms, anchorCatemoto, rawHex,
    });
  } catch {
    return { kind: 'error', code: 'broadcast_unknown' };
  }
  if (response.httpStatus === 201 &&
      typeof response.body === 'object' && response.body !== null &&
      'txid' in response.body && typeof response.body.txid === 'string' &&
      /^[0-9a-f]{64}$/.test(response.body.txid))
    return { kind: 'submitted', txid: response.body.txid };
  if (response.httpStatus >= 400 &&
      typeof response.body === 'object' && response.body !== null &&
      'error' in response.body && typeof response.body.error === 'string' &&
      isIntentSubmissionCode(response.body.error))
    return { kind: 'error', code: response.body.error };
  return { kind: 'error', code: 'broadcast_unknown' };
}

export async function cate20DexRequest(
  chain: ChainNameEnum,
  path: string,
  method: 'GET' | 'POST' = 'GET',
  payload?: unknown,
  signal?: AbortSignal,
): Promise<Cate20DexRawResponse> {
  const response = await fetch(`${cate20DexEndpoint(chain)}${path}`, {
    method,
    headers:
      payload === undefined
        ? undefined
        : { 'content-type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal }),
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  return { httpStatus: response.status, body };
}

export function cate20DexIntentReady(
  chain: ChainNameEnum,
  txid: string,
  signal?: AbortSignal,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(chain, `/intents/${encodeURIComponent(txid)}/ready`, 'GET', undefined, signal);
}

export function cate20DexListIntent(
  chain: ChainNameEnum,
  txid: string,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(
    chain,
    `/intents/${encodeURIComponent(txid)}/list`,
    'POST',
  );
}

export function cate20DexOffers(
  chain: ChainNameEnum,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(chain, '/offers');
}

export function cate20DexOffer(
  chain: ChainNameEnum,
  id: string,
  signal?: AbortSignal,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(chain, `/offers/${encodeURIComponent(id)}`, 'GET', undefined, signal);
}

export function cate20DexSubmitOffer(
  chain: ChainNameEnum,
  offer: Cate20DexSignedIntentOffer,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(chain, '/offers', 'POST', { offer });
}

export function cate20DexSubmitFill(
  chain: ChainNameEnum,
  id: string,
  buyer: Cate20DexCoin,
  rawHex: string,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(
    chain,
    `/offers/${encodeURIComponent(id)}/fill`,
    'POST',
    {
      buyer,
      rawHex,
    },
  );
}

export function cate20DexTradeStatusRequest(
  chain: ChainNameEnum,
  id: string,
  signal?: AbortSignal,
): Promise<Cate20DexRawResponse> {
  return cate20DexRequest(
    chain,
    `/offers/${encodeURIComponent(id)}/status`,
    'GET',
    undefined,
    signal,
  );
}

export type Cate20DexReadyIntent = Extract<
  Cate20Intent,
  { status: 'accepted' }
>;

export type Cate20DexRelayTip = {
  height: number;
  hash: string;
  source: string;
};

export type Cate20DexCoin = {
  txid: number[];
  vout: number;
  value_zat: number;
  pubkey: number[];
  script_sig: number[];
};

export type Cate20DexSignedIntentOffer = {
  seller: [Cate20DexCoin, Cate20DexCoin];
  intent_txid: number[];
  intent_record: number[];
  fill_record: number[];
  payout_zat: number;
  expiry_height: number;
};

export type Cate20DexTradeState =
  | 'awaiting_signature'
  | 'open'
  | 'submitting'
  | 'broadcast'
  | 'pending_relay'
  | 'complete'
  | 'relay_inert'
  | 'expired'
  | 'spent'
  | 'stale';

type Cate20DexListingBase = {
  id: string;
  intent: Cate20DexReadyIntent;
  seller: string;
  relayTip: Cate20DexRelayTip;
};

export type Cate20DexAwaitingSignature = Cate20DexListingBase & {
  status: 'awaiting_signature';
};

export type Cate20DexExistingListing = Cate20DexListingBase & {
  status: Exclude<Cate20DexTradeState, 'awaiting_signature'>;
  offer?: Cate20DexSignedIntentOffer;
  txid?: string;
  buyer?: string;
  confirmations?: number;
};

export type Cate20DexIntentListing =
  Cate20DexAwaitingSignature | Cate20DexExistingListing;

export type Cate20DexIntentOfferSummary = Cate20DexListingBase & {
  sale: null;
  status: Cate20DexTradeState;
  txid: string | null;
};

export type Cate20DexOffersResponse = Cate20DexIntentOfferSummary[];

export type Cate20DexSignedOfferRow = Cate20DexExistingListing & {
  offer: Cate20DexSignedIntentOffer;
};

export type Cate20DexOpenSignedOfferRow = Cate20DexSignedOfferRow & {
  status: 'open';
};

export type Cate20DexOfferDetail =
  Cate20DexAwaitingSignature | Cate20DexExistingListing;

export type Cate20DexFillSubmission = {
  id: string;
  status: 'broadcast';
  txid: string;
  relayTip: Cate20DexRelayTip;
};

export type Cate20DexTradeStatus = {
  id: string;
  status: Cate20DexTradeState;
  txid: string | null;
  confirmations: number;
  relayTip: Cate20DexRelayTip;
};

export type Cate20DexIntentErrorCode =
  | 'relay_stale'
  | 'intent_not_ready'
  | 'invalid_intent_id'
  | 'node_unavailable'
  | 'request_rejected'
  | 'not_found';

export type Cate20DexIntentErrorResponse = {
  error: Cate20DexIntentErrorCode;
};

export type Cate20DexPollErrorCode =
  | 'invalid_offer_id'
  | 'offer_not_found'
  | 'request_rejected'
  | 'invalid_status_response'
  | 'dex_unavailable';

export type Cate20DexPollErrorKey =
  | 'cate20-dex.invalid-offer-id'
  | 'cate20-dex.offer-not-found'
  | 'cate20-dex.request-rejected'
  | 'cate20-dex.invalid-status'
  | 'cate20-dex.unavailable';

export type Cate20DexPollResult =
  | { kind: 'complete'; trade: Cate20DexTradeStatus }
  | { kind: 'stopped'; trade: Cate20DexTradeStatus }
  | { kind: 'cancelled' }
  | (ErrorKeyed<Cate20DexPollErrorKey> & { code: Cate20DexPollErrorCode });

const dexTxid = /^[0-9a-f]{64}$/;
const isDexHash = (value: unknown): value is string =>
  typeof value === 'string' && dexTxid.test(value);
const isDexRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isDexHeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isTradeState = (value: unknown): value is Cate20DexTradeState =>
  value === 'awaiting_signature' ||
  value === 'open' ||
  value === 'submitting' ||
  value === 'broadcast' ||
  value === 'pending_relay' ||
  value === 'complete' ||
  value === 'relay_inert' ||
  value === 'expired' ||
  value === 'spent' ||
  value === 'stale';

const isDexAccount = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const isDexByteArray = (value: unknown, length?: number): value is number[] =>
  Array.isArray(value) &&
  (length === undefined || value.length === length) &&
  value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255);
const isDexCoin = (value: unknown): value is Cate20DexCoin =>
  isDexRecord(value) &&
  isDexByteArray(value.txid, 32) &&
  isDexHeight(value.vout) &&
  value.vout <= 0xffffffff &&
  isDexHeight(value.value_zat) &&
  value.value_zat > 0 &&
  isDexByteArray(value.pubkey, 33) &&
  (value.pubkey[0] === 2 || value.pubkey[0] === 3) &&
  isDexByteArray(value.script_sig);
const byteHex = (bytes: number[]): string =>
  bytes.map(byte => byte.toString(16).padStart(2, '0')).join('');
const byteInteger = (bytes: number[]): bigint =>
  bytes.reduce((number, byte) => number * 256n + BigInt(byte), 0n);

function sellerSignature(coin: Cate20DexCoin) {
  const script = coin.script_sig;
  const length = script[0];
  if (length < 9 || length > 73 || script.length !== length + 35 ||
      script[length] !== 0x83 || script[length + 1] !== 33 ||
      !coin.pubkey.every((byte, i) => script[length + 2 + i] === byte) ||
      script[1] !== 0x30 || script[2] !== length - 3) return false;
  let offset = 3;
  for (let i = 0; i < 2; i += 1) {
    const size = script[offset + 1];
    const start = offset + 2;
    if (script[offset] !== 2 || size < 1 || size > 33 || start + size > length ||
        script[start] >= 128 || (script[start] === 0 && (size === 1 || script[start + 1] < 128))) return false;
    offset = start + size;
  }
  return offset === length;
}

function signedOffer(
  value: unknown,
  intent: Cate20DexReadyIntent,
): Cate20DexSignedIntentOffer | undefined {
  if (
    !isDexRecord(value) ||
    !Array.isArray(value.seller) ||
    value.seller.length !== 2 ||
    !isDexCoin(value.seller[0]) ||
    !isDexCoin(value.seller[1]) ||
    !sellerSignature(value.seller[0]) || !sellerSignature(value.seller[1]) ||
    byteHex(value.seller[0].pubkey) !== byteHex(value.seller[1].pubkey) ||
    byteHex([...ripemd160(sha256(Uint8Array.from(value.seller[0].pubkey)))]) !== intent.seller ||
    (value.seller[0].vout === value.seller[1].vout &&
      byteHex(value.seller[0].txid) === byteHex(value.seller[1].txid)) ||
    !isDexByteArray(value.intent_txid, 32) ||
    !isDexByteArray(value.intent_record, 51) ||
    !isDexByteArray(value.fill_record, 43) ||
    !isDexHeight(value.payout_zat) ||
    !isDexHeight(value.expiry_height) ||
    byteHex(value.intent_txid) !== intent.txid ||
    byteHex([...value.seller[0].txid].reverse()) !== intent.txid ||
    value.seller[0].vout !== 1 ||
    value.expiry_height !== intent.expiryHeight ||
    byteHex(value.intent_record.slice(0, 7)) !==
      `434154530201${intentNetworkTag[intent.network]}` ||
    byteHex(value.fill_record.slice(0, 7)) !==
      `434154530202${intentNetworkTag[intent.network]}` ||
    byteHex(value.fill_record.slice(7, 39)) !== intent.txid ||
    byteInteger(value.fill_record.slice(39, 43)) !== 1n ||
    byteInteger(value.intent_record.slice(15, 31)).toString() !==
      intent.amount ||
    byteInteger(value.intent_record.slice(31, 39)).toString() !==
      intent.nonce ||
    byteInteger(value.intent_record.slice(39, 47)).toString() !==
      intent.priceCatemoto ||
    Number(byteInteger(value.intent_record.slice(47, 51))) !==
      intent.expiryHeight ||
    BigInt(value.payout_zat) !==
      BigInt(value.seller[0].value_zat) +
        BigInt(value.seller[1].value_zat) +
        BigInt(intent.priceCatemoto)
  )
    return undefined;
  const ticker = value.intent_record.slice(7, 15);
  const tickerBytes = [...intent.ticker].map(letter => letter.charCodeAt(0));
  if (ticker.some((byte, index) => byte !== (tickerBytes[index] ?? 0)))
    return undefined;
  return {
    seller: [value.seller[0], value.seller[1]],
    intent_txid: value.intent_txid,
    intent_record: value.intent_record,
    fill_record: value.fill_record,
    payout_zat: value.payout_zat,
    expiry_height: value.expiry_height,
  };
}

export function parseCate20DexSignedOffer(
  value: unknown,
  intent: Cate20DexReadyIntent,
): Cate20DexSignedIntentOffer | undefined {
  return signedOffer(value, intent);
}

function atomic(text: unknown): text is string {
  return typeof text === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(text) && BigInt(text) < 2n ** 64n;
}

export function parseCate20DexCompletedFill(
  value: unknown, buyerHash: string, priceCatemoto: string,
) {
  if (!isDexRecord(value) || !isDexCoin(value.buyer) ||
      typeof value.rawHex !== 'string' || !/^(?:[0-9a-f]{2})+$/.test(value.rawHex) ||
      !isDexHash(value.txid) || !atomic(value.feeCatemoto) || value.feeCatemoto === '0' ||
      !atomic(value.requiredCatemoto) || !atomic(value.changeCatemoto) || !atomic(priceCatemoto) ||
      byteHex([...ripemd160(sha256(Uint8Array.from(value.buyer.pubkey)))]) !== buyerHash ||
      value.buyer.script_sig.length !== 0) return undefined;
  const required = BigInt(priceCatemoto) + BigInt(value.feeCatemoto);
  const change = BigInt(value.changeCatemoto);
  if (BigInt(value.requiredCatemoto) !== required || BigInt(value.buyer.value_zat) !== required + change ||
      (change !== 0n && change < 1000n)) return undefined;
  return { buyer: value.buyer, rawHex: value.rawHex, txid: value.txid, feeCatemoto: value.feeCatemoto,
    requiredCatemoto: value.requiredCatemoto, changeCatemoto: value.changeCatemoto };
}

function relayTip(value: unknown): Cate20DexRelayTip | undefined {
  if (
    !isDexRecord(value) ||
    !isDexHeight(value.height) ||
    !isDexHash(value.hash) ||
    typeof value.source !== 'string' ||
    value.source.length === 0
  )
    return undefined;
  return { height: value.height, hash: value.hash, source: value.source };
}

function acceptedIntent(
  value: unknown,
  id: string,
  network: Cate20DexNetwork,
): Cate20DexReadyIntent | undefined {
  const intent = parseCate20Intent(value, id, network);
  return intent?.status === 'accepted' ? intent : undefined;
}

function listing(
  value: unknown,
  id: string,
  network: Cate20DexNetwork,
): Cate20DexIntentListing | undefined {
  if (
    !isDexRecord(value) ||
    value.id !== id ||
    !isDexAccount(value.seller) ||
    !isTradeState(value.status)
  )
    return undefined;
  const intent = acceptedIntent(value.intent, id, network);
  const tip = relayTip(value.relayTip);
  if (!intent || !tip || value.seller !== intent.seller) return undefined;
  const base = { id, seller: value.seller, intent, relayTip: tip };
  if (value.status === 'open' || value.status === 'awaiting_signature') {
    if (value.txid !== undefined || value.buyer !== undefined ||
        (value.confirmations !== undefined && value.confirmations !== 0) ||
        intent.tip !== intent.scannedHeight || intent.tip >= intent.expiryHeight ||
        tip.height > intent.tip || (tip.height === intent.tip && tip.hash !== intent.scannedHash)) return undefined;
  }
  if (value.status === 'awaiting_signature') {
    if (value.offer !== undefined) return undefined;
    return { ...base, status: 'awaiting_signature' };
  }
  const offer =
    value.offer === undefined ? undefined : signedOffer(value.offer, intent);
  if (value.offer !== undefined && !offer) return undefined;
  if (
    (value.status === 'open' ||
      value.status === 'submitting' ||
      value.status === 'broadcast' ||
      value.status === 'pending_relay' ||
      value.status === 'complete' ||
      value.status === 'relay_inert' ||
      value.status === 'spent') &&
    !offer
  )
    return undefined;
  if (value.txid !== undefined && !isDexHash(value.txid)) return undefined;
  if (value.buyer !== undefined && !isDexAccount(value.buyer)) return undefined;
  if (value.confirmations !== undefined && !isDexHeight(value.confirmations))
    return undefined;
  return {
    ...base,
    status: value.status,
    ...(offer === undefined ? {} : { offer }),
    ...(value.txid === undefined ? {} : { txid: value.txid }),
    ...(value.buyer === undefined ? {} : { buyer: value.buyer }),
    ...(value.confirmations === undefined
      ? {}
      : { confirmations: value.confirmations }),
  };
}

function summary(value: unknown, network: Cate20DexNetwork): Cate20DexIntentOfferSummary | undefined {
  if (
    !isDexRecord(value) ||
    !isDexHash(value.id) ||
    value.sale !== null ||
    !isDexAccount(value.seller) ||
    !isTradeState(value.status) ||
    (value.txid !== null && !isDexHash(value.txid))
  )
    return undefined;
  const intent = acceptedIntent(value.intent, value.id, network);
  const tip = relayTip(value.relayTip);
  if (!intent || !tip || value.seller !== intent.seller) return undefined;
  return {
    id: value.id,
    sale: null,
    intent,
    seller: value.seller,
    status: value.status,
    txid: value.txid,
    relayTip: tip,
  };
}

function fillSubmission(
  value: unknown,
  id: string,
): Cate20DexFillSubmission | undefined {
  if (
    !isDexRecord(value) ||
    value.id !== id ||
    value.status !== 'broadcast' ||
    !isDexHash(value.txid)
  )
    return undefined;
  const tip = relayTip(value.relayTip);
  return tip
    ? { id, status: 'broadcast', txid: value.txid, relayTip: tip }
    : undefined;
}

export type Cate20DexClientErrorCode =
  | 'relay_stale'
  | 'intent_not_ready'
  | 'offer_not_found'
  | 'request_rejected'
  | 'invalid_response'
  | 'dex_unavailable';
export type Cate20DexClientErrorKey =
  | 'cate20-dex.relay-stale'
  | 'cate20-dex.intent-not-ready'
  | 'cate20-dex.offer-not-found'
  | 'cate20-dex.request-rejected'
  | 'cate20-dex.invalid-response'
  | 'cate20-dex.unavailable';
export type Cate20DexClientFailure = ErrorKeyed<Cate20DexClientErrorKey> & {
  code: Cate20DexClientErrorCode;
};
export type Cate20DexClientResult<K extends string, T> =
  { kind: K; data: T } | Cate20DexClientFailure;

function clientFailure(code: Cate20DexClientErrorCode): Cate20DexClientFailure {
  const keys: Record<Cate20DexClientErrorCode, Cate20DexClientErrorKey> = {
    relay_stale: 'cate20-dex.relay-stale',
    intent_not_ready: 'cate20-dex.intent-not-ready',
    offer_not_found: 'cate20-dex.offer-not-found',
    request_rejected: 'cate20-dex.request-rejected',
    invalid_response: 'cate20-dex.invalid-response',
    dex_unavailable: 'cate20-dex.unavailable',
  };
  return { kind: 'error', code, errorKey: keys[code] };
}

async function validatedDex<K extends string, T>(
  load: () => Promise<Cate20DexRawResponse>,
  httpStatus: number,
  parse: (body: unknown) => T | undefined,
  kind: K,
): Promise<Cate20DexClientResult<K, T>> {
  let response: Cate20DexRawResponse;
  try {
    response = await load();
  } catch {
    return clientFailure('dex_unavailable');
  }
  if (response.httpStatus !== httpStatus) {
    if (response.body === undefined) return clientFailure('invalid_response');
    if (isDexRecord(response.body)) {
      if (response.body.error === 'relay_stale')
        return clientFailure('relay_stale');
      if (response.body.error === 'intent_not_ready')
        return clientFailure('intent_not_ready');
      if (
        response.httpStatus === 404 &&
        response.body.error === 'offer_not_found'
      )
        return clientFailure('offer_not_found');
    }
    return clientFailure('request_rejected');
  }
  const data = parse(response.body);
  return data === undefined
    ? clientFailure('invalid_response')
    : { kind, data };
}

export function cate20DexReady(
  chain: ChainNameEnum,
  txid: string,
  signal?: AbortSignal,
): Promise<Cate20DexClientResult<'readyIntent', Cate20DexReadyIntent>> {
  return validatedDex(
    () => cate20DexIntentReady(chain, txid, signal),
    200,
    body => acceptedIntent(body, txid, cate20DexNetwork(chain) ?? 'devnet'),
    'readyIntent',
  );
}

export function cate20DexListedIntent(
  chain: ChainNameEnum,
  txid: string,
): Promise<Cate20DexClientResult<'listing', Cate20DexIntentListing>> {
  return validatedDex(
    () => cate20DexListIntent(chain, txid),
    201,
    body => listing(body, txid, cate20DexNetwork(chain) ?? 'devnet'),
    'listing',
  );
}

export function cate20DexOfferSummaries(
  chain: ChainNameEnum,
): Promise<Cate20DexClientResult<'offerSummaries', Cate20DexOffersResponse>> {
  return validatedDex(
    () => cate20DexOffers(chain),
    200,
    body => {
      if (!Array.isArray(body)) return undefined;
      const network = cate20DexNetwork(chain) ?? 'devnet';
      const summaries = body.map(value => summary(value, network));
      return summaries.every(value => value !== undefined)
        ? summaries
        : undefined;
    },
    'offerSummaries',
  );
}

export function cate20DexOfferDetails(
  chain: ChainNameEnum,
  id: string,
  signal?: AbortSignal,
): Promise<Cate20DexClientResult<'offerDetail', Cate20DexOfferDetail>> {
  return validatedDex(
    () => cate20DexOffer(chain, id, signal),
    200,
    body => listing(body, id, cate20DexNetwork(chain) ?? 'devnet'),
    'offerDetail',
  );
}

export async function cate20DexFullSignedOffer(
  chain: ChainNameEnum,
  id: string,
): Promise<Cate20DexClientResult<'signedOffer', Cate20DexOpenSignedOfferRow>> {
  const detail = await cate20DexOfferDetails(chain, id);
  if (detail.kind === 'error') return detail;
  if (detail.data.status !== 'open' || !detail.data.offer)
    return clientFailure('intent_not_ready');
  return {
    kind: 'signedOffer',
    data: { ...detail.data, status: 'open', offer: detail.data.offer },
  };
}

function sameIntentTerms(a: Cate20DexReadyIntent, b: Cate20DexReadyIntent) {
  return a.txid === b.txid && a.id === b.id && a.seller === b.seller && a.anchorVout === b.anchorVout &&
    a.ticker === b.ticker && a.amount === b.amount && a.priceCatemoto === b.priceCatemoto && a.nonce === b.nonce &&
    a.expiryHeight === b.expiryHeight && a.acceptedHeight === b.acceptedHeight &&
    a.intentActivationHeight === b.intentActivationHeight;
}

export async function cate20DexVerifiedPurchase(
  chain: ChainNameEnum, id: string, buyer: string, walletTip: number,
): Promise<Cate20DexClientResult<'signedOffer', Cate20DexOpenSignedOfferRow>> {
  if (!cate20DexNetwork(chain) || !isDexHash(id) || !isDexAccount(buyer))
    return clientFailure('invalid_response');
  const response = await cate20DexTradeStatusRequest(chain, id).catch(() => undefined);
  if (!response) return clientFailure('dex_unavailable');
  if (response.httpStatus === 404) return clientFailure('offer_not_found');
  const status = cate20DexValidatedTradeStatus(response, id);
  if (!status) return clientFailure('invalid_response');
  if (status.status !== 'open') return clientFailure('intent_not_ready');
  const [signed, relay, dex] = await Promise.all([
    cate20DexFullSignedOffer(chain, id), cate20Intent(chain, id), cate20DexReady(chain, id),
  ]);
  if (signed.kind === 'error') return signed;
  if (dex.kind === 'error') return dex;
  if (relay.kind === 'error') return clientFailure(relay.code === 'relay_unavailable' ? 'dex_unavailable' : 'relay_stale');
  const accepted = relay.intent;
  if (accepted.status !== 'accepted' || accepted.expiryHeight <= walletTip || accepted.seller === buyer)
    return clientFailure('intent_not_ready');
  const row = signed.data;
  if (!sameIntentTerms(row.intent, accepted) || !sameIntentTerms(dex.data, accepted))
    return clientFailure('invalid_response');
  if (accepted.tip !== walletTip || accepted.scannedHeight !== walletTip ||
      dex.data.tip !== walletTip || dex.data.scannedHeight !== walletTip || dex.data.scannedHash !== accepted.scannedHash ||
      row.intent.tip !== walletTip || row.intent.scannedHeight !== walletTip || row.intent.scannedHash !== accepted.scannedHash ||
      row.relayTip.height !== status.relayTip.height || row.relayTip.hash !== status.relayTip.hash ||
      row.relayTip.height < accepted.acceptedHeight || row.relayTip.height > walletTip ||
      (row.relayTip.height === walletTip && row.relayTip.hash !== accepted.scannedHash))
    return clientFailure('relay_stale');
  return { kind: 'signedOffer', data: { ...row, intent: accepted } };
}

export function cate20DexPublishedOffer(
  chain: ChainNameEnum,
  offer: Cate20DexSignedIntentOffer,
): Promise<
  Cate20DexClientResult<'publishedOffer', Cate20DexOpenSignedOfferRow>
> {
  const id = byteHex(offer.intent_txid);
  return validatedDex(
    () => cate20DexSubmitOffer(chain, offer),
    201,
    body => {
      const row = listing(body, id, cate20DexNetwork(chain) ?? 'devnet');
      return row?.status === 'open' &&
        row.offer &&
        JSON.stringify(row.offer) === JSON.stringify(offer)
        ? { ...row, status: 'open', offer: row.offer }
        : undefined;
    },
    'publishedOffer',
  );
}

export function cate20DexBroadcastFill(
  chain: ChainNameEnum,
  id: string,
  buyer: Cate20DexCoin,
  rawHex: string,
): Promise<Cate20DexClientResult<'fillBroadcast', Cate20DexFillSubmission>> {
  return validatedDex(
    async () => {
      const response = await cate20DexSubmitFill(chain, id, buyer, rawHex);
      if (response.httpStatus === 200) return response;
      const { body, httpStatus } = response;
      if ((httpStatus === 400 || httpStatus === 404) && isDexRecord(body) &&
          typeof body.error === 'string' && [
            'offer_not_found', 'offer_not_open', 'invalid_raw_transaction', 'invalid_buyer', 'self_trade',
            'relay_stale', 'intent_not_ready', 'invalid_intent_offer', 'intent_offer_mismatch',
            'intent_chain_mismatch', 'wrong_intent_anchor', 'seller_outpoint_spent', 'outpoint_spent',
            'seller_prevout_mismatch', 'prevout_mismatch', 'invalid_coin', 'wrong_seller_coin',
          ].includes(body.error)) return response;
      return { httpStatus, body: undefined };
    },
    200,
    body => fillSubmission(body, id),
    'fillBroadcast',
  );
}

export function cate20DexValidatedTradeStatus(
  response: Cate20DexRawResponse,
  id: string,
): Cate20DexTradeStatus | undefined {
  const body = response.body;
  if (
    response.httpStatus !== 200 ||
    !isDexRecord(body) ||
    body.id !== id ||
    !isTradeState(body.status) ||
    (body.txid !== null && !isDexHash(body.txid)) ||
    !isDexHeight(body.confirmations) ||
    !isDexRecord(body.relayTip) ||
    !isDexHeight(body.relayTip.height) ||
    !isDexHash(body.relayTip.hash) ||
    typeof body.relayTip.source !== 'string' ||
    body.relayTip.source.length === 0
  )
    return undefined;
  if (
    (body.status === 'broadcast' ||
      body.status === 'pending_relay' ||
      body.status === 'complete' ||
      body.status === 'relay_inert') &&
    body.txid === null
  )
    return undefined;
  if (body.txid === null && body.confirmations !== 0) return undefined;
  if ((body.status === 'awaiting_signature' || body.status === 'open') &&
      (body.txid !== null || body.confirmations !== 0)) return undefined;
  if (
    (body.status === 'pending_relay' ||
      body.status === 'complete' ||
      body.status === 'relay_inert' ||
      (body.status === 'spent' && body.txid !== null)) &&
    body.confirmations < 1
  )
    return undefined;
  return {
    id,
    status: body.status,
    txid: body.txid,
    confirmations: body.confirmations,
    relayTip: {
      height: body.relayTip.height,
      hash: body.relayTip.hash,
      source: body.relayTip.source,
    },
  };
}

const pollFailure = (code: Cate20DexPollErrorCode): Cate20DexPollResult => {
  const keys: Record<Cate20DexPollErrorCode, Cate20DexPollErrorKey> = {
    invalid_offer_id: 'cate20-dex.invalid-offer-id',
    offer_not_found: 'cate20-dex.offer-not-found',
    request_rejected: 'cate20-dex.request-rejected',
    invalid_status_response: 'cate20-dex.invalid-status',
    dex_unavailable: 'cate20-dex.unavailable',
  };
  return { kind: 'error', code, errorKey: keys[code] };
};

function waitForPoll(
  intervalMs: number,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, intervalMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function cate20DexPollTradeStatus(
  chain: ChainNameEnum,
  id: string,
  onStatus: (trade: Cate20DexTradeStatus) => void,
  signal?: AbortSignal,
  intervalMs = 10_000,
): Promise<Cate20DexPollResult> {
  if (!isDexHash(id)) return pollFailure('invalid_offer_id');
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 0)
    return pollFailure('invalid_status_response');
  while (!signal?.aborted) {
    let response: Cate20DexRawResponse;
    try {
      response = await cate20DexTradeStatusRequest(chain, id, signal);
    } catch {
      return signal?.aborted
        ? { kind: 'cancelled' }
        : pollFailure('dex_unavailable');
    }
    if (signal?.aborted) return { kind: 'cancelled' };
    if (response.httpStatus !== 200) {
      if (
        response.httpStatus === 404 &&
        isDexRecord(response.body) &&
        response.body.error === 'offer_not_found'
      )
        return pollFailure('offer_not_found');
      return pollFailure('request_rejected');
    }
    const trade = cate20DexValidatedTradeStatus(response, id);
    if (!trade) return pollFailure('invalid_status_response');
    onStatus(trade);
    if (trade.status === 'complete') return { kind: 'complete', trade };
    if (
      trade.status === 'expired' ||
      trade.status === 'spent' ||
      trade.status === 'relay_inert' ||
      trade.status === 'stale'
    )
      return { kind: 'stopped', trade };
    if (!(await waitForPoll(intervalMs, signal))) return { kind: 'cancelled' };
  }
  return { kind: 'cancelled' };
}
