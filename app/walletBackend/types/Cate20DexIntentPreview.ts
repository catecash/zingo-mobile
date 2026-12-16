/**
 * The selected input covers requiredCatemoto = anchorCatemoto + feeCatemoto.
 * Rust verifies the signed transaction returns fundingCatemoto - requiredCatemoto
 * to the seller as changeCatemoto, with "0" for exact funding.
 */
export type Cate20DexIntentPreview = Readonly<{
  rawHex: string;
  seller: string;
  ticker: string;
  amount: string;
  nonce: string;
  priceCatemoto: string;
  feeCatemoto: string;
  anchorCatemoto: string;
  requiredCatemoto: string;
  fundingTxid: string;
  fundingVout: number;
  fundingCatemoto: string;
  changeCatemoto: string;
  expiryHeight: number;
  anchorVout: 1;
}>;

export type Cate20DexPreviewError = 'invalid_terms' | 'stale_wallet_data' | 'insufficient_funds';

export type Cate20DexPreviewResult =
  | { kind: 'preview'; preview: Cate20DexIntentPreview }
  | { kind: 'error'; code: Cate20DexPreviewError };

export type Cate20DexIntentPreviewOutcome = Cate20DexPreviewResult | { kind: 'error'; code: 'invalid_preview' };

const MAX_U64 = 2n ** 64n - 1n;
const MAX_U128 = 2n ** 128n - 1n;
const MAX_U32 = 0xffffffff;
const DECIMAL = /^(0|[1-9][0-9]*)$/;
const HEX_32 = /^[0-9a-fA-F]{64}$/;
const HEX_BYTES = /^(?:[0-9a-fA-F]{2})+$/;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && !!value && !Array.isArray(value);

const decimal = (value: unknown, max: bigint): value is string =>
  typeof value === 'string' && DECIMAL.test(value) &&
  value.length <= max.toString().length && BigInt(value) <= max;

const catemoto = (value: unknown): value is string => decimal(value, MAX_U64);
export const validIntentNonce = (value: unknown): value is string => decimal(value, MAX_U64);
export const validIntentAnchor = (value: unknown): value is string =>
  catemoto(value) && BigInt(value) >= 1000n;

const uint32 = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_U32;

type IntentTerms = Pick<Cate20DexIntentPreview, 'ticker' | 'amount' | 'priceCatemoto' | 'expiryHeight'>;

export function validIntentTerms(value: Record<string, unknown>): value is Record<string, unknown> & IntentTerms {
  return typeof value.ticker === 'string' && /^[A-Z]{1,8}$/.test(value.ticker) &&
    decimal(value.amount, MAX_U128) && BigInt(value.amount) > 0n &&
    catemoto(value.priceCatemoto) && BigInt(value.priceCatemoto) > 0n &&
    uint32(value.expiryHeight) && value.expiryHeight > 0;
}

export function parseCate20DexPreviewResult(value: unknown): Cate20DexIntentPreviewOutcome {
  if (record(value) && Object.keys(value).length === 2) {
    if (value.kind === 'preview' && 'preview' in value)
      return parseCate20DexIntentPreview(value.preview);
    if (value.kind === 'error' && (value.code === 'invalid_terms' ||
        value.code === 'stale_wallet_data' || value.code === 'insufficient_funds'))
      return { kind: 'error', code: value.code };
  }
  return { kind: 'error', code: 'invalid_preview' };
}

export function parseCate20DexIntentPreview(value: unknown): Cate20DexIntentPreviewOutcome {
  if (!record(value) || typeof value.rawHex !== 'string' || !HEX_BYTES.test(value.rawHex) ||
      typeof value.seller !== 'string' || value.seller.length === 0 ||
      !validIntentTerms(value) || !validIntentNonce(value.nonce) ||
      !catemoto(value.feeCatemoto) || !validIntentAnchor(value.anchorCatemoto) ||
      !catemoto(value.requiredCatemoto) ||
      typeof value.fundingTxid !== 'string' || !HEX_32.test(value.fundingTxid) ||
      !uint32(value.fundingVout) || !catemoto(value.fundingCatemoto) ||
      !catemoto(value.changeCatemoto) ||
      value.anchorVout !== 1)
    return { kind: 'error', code: 'invalid_preview' };

  const required = BigInt(value.anchorCatemoto) + BigInt(value.feeCatemoto);
  const funding = BigInt(value.fundingCatemoto);
  if (BigInt(value.feeCatemoto) === 0n || required > MAX_U64 ||
      value.requiredCatemoto !== String(required) || funding < required ||
      value.changeCatemoto !== String(funding - required))
    return { kind: 'error', code: 'invalid_preview' };

  return { kind: 'preview', preview: {
    rawHex: value.rawHex,
    seller: value.seller,
    ticker: value.ticker,
    amount: value.amount,
    nonce: value.nonce,
    priceCatemoto: value.priceCatemoto,
    feeCatemoto: value.feeCatemoto,
    anchorCatemoto: value.anchorCatemoto,
    requiredCatemoto: value.requiredCatemoto,
    fundingTxid: value.fundingTxid,
    fundingVout: value.fundingVout,
    fundingCatemoto: value.fundingCatemoto,
    changeCatemoto: value.changeCatemoto,
    expiryHeight: value.expiryHeight,
    anchorVout: 1,
  } };
}
