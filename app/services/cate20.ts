import { ChainNameEnum } from '@app/AppState';
import type { ErrorKeyed } from '@app/AppState/types/Result';

export function endpoint(chain: ChainNameEnum): { explorer: string; relay: string; network: string } {
  if (chain === ChainNameEnum.catecashDevnetChainName)
    return { explorer: 'https://scan-devnet.catecash.com',
      relay: 'https://relay-devnet.catecash.com', network: 'devnet' };
  if (chain === ChainNameEnum.catecashTestnetChainName)
    return { explorer: 'https://scan-testnet.catecash.com',
      relay: 'https://relay-testnet.catecash.com', network: 'testnet' };
  if (chain === ChainNameEnum.catecashMainnetChainName)
    return { explorer: 'https://scan.catecash.com',
      relay: 'https://relay.catecash.com', network: 'mainnet' };
  throw new Error('Unsupported token network.');
}

export type Cate20DexNetwork = 'devnet' | 'testnet' | 'mainnet';

const dexGenesis: Record<Cate20DexNetwork, string> = {
  devnet: '6b9c4d783359202111571c123309b2c0511d1bf9036f74dee4921f04e1f0a9cf',
  testnet: '15999c77e978a180c2f3fe2ec8478f8123e5c923f20bedaaf1b156fc38c4dda2',
  mainnet: '050bf7476db81684aeb38337fc931bd8bc4480fde43fb0a14fef172f85c5c323',
};

export function cate20DexNetwork(chain: ChainNameEnum): Cate20DexNetwork | undefined {
  if (chain === ChainNameEnum.catecashDevnetChainName) return 'devnet';
  if (chain === ChainNameEnum.catecashTestnetChainName) return 'testnet';
  if (chain === ChainNameEnum.catecashMainnetChainName) return 'mainnet';
  return undefined;
}

export function cate20DexPlatform(chain: ChainNameEnum, platform?: string): boolean {
  const network = cate20DexNetwork(chain);
  return !!network && (network === 'devnet' || platform === 'ios');
}

export function cate20DexEndpoint(chain: ChainNameEnum): string {
  if (!cate20DexNetwork(chain))
    throw new Error('CATE-20 DEX is unavailable on this network.');
  return `${endpoint(chain).relay}/dex`;
}

export type Cate20RelayErrorCode = 'relay_starting' | 'relay_sync_failed';

export type Cate20RelayStatus =
  | { kind: 'ready'; network: Cate20DexNetwork; genesis: string; scannedHeight: number;
      tip: number; scannedHash: string; intentActivationHeight: number }
  | { kind: 'error'; error: Cate20RelayErrorCode };

export type Cate20IntentBase = {
  network: Cate20DexNetwork;
  id: string;
  txid: string;
  anchorVout: 1;
  seller: string;
  ticker: string;
  amount: string;
  priceCatemoto: string;
  nonce: string;
  expiryHeight: number;
  acceptedHeight: number;
  scannedHeight: number;
  scannedHash: string;
  tip: number;
  confirmations: number;
  intentActivationHeight: number;
};

export type Cate20Intent =
  | (Cate20IntentBase & { status: 'accepted' })
  | (Cate20IntentBase & { status: 'expired' })
  | (Cate20IntentBase & { status: 'filled'; fillTxid: string;
      filledHeight: number; buyer: string });

export type Cate20IntentLookupErrorCode = Cate20RelayErrorCode |
  'invalid_intent_id' | 'intent_not_found' | 'invalid_intent_response' |
  'relay_unavailable' | 'unsupported_network';

export type Cate20IntentLookupErrorKey =
  'cate20-intent.invalid-id' | 'cate20-intent.not-found' |
  'cate20-intent.relay-starting' | 'cate20-intent.relay-sync-failed' |
  'cate20-intent.invalid-response' | 'cate20-intent.relay-unavailable' |
  'cate20-intent.unsupported-network';

export type Cate20IntentFailure = ErrorKeyed<Cate20IntentLookupErrorKey> & {
  code: Cate20IntentLookupErrorCode;
};

export type Cate20IntentLookupResult =
  | { kind: 'intent'; intent: Cate20Intent }
  | Cate20IntentFailure;

const txidPattern = /^[0-9a-f]{64}$/;
const accountPattern = /^[0-9a-f]{40}$/;
const tickerPattern = /^[A-Z]{1,8}$/;
const positiveDecimal = /^[1-9][0-9]*$/;
const nonnegativeDecimal = /^(0|[1-9][0-9]*)$/;
const maxUint64 = 2n ** 64n - 1n;
const maxUint128 = 2n ** 128n - 1n;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isHash = (value: unknown): value is string =>
  typeof value === 'string' && txidPattern.test(value);
const isAccount = (value: unknown): value is string =>
  typeof value === 'string' && accountPattern.test(value);
const isHeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isDecimal = (value: unknown, positive: boolean, maximum: bigint): value is string =>
  typeof value === 'string' &&
  (positive ? positiveDecimal : nonnegativeDecimal).test(value) &&
  value.length <= maximum.toString().length &&
  BigInt(value) <= maximum;

export function parseCate20Intent(
  value: unknown, txid: string, network: Cate20DexNetwork = 'devnet',
): Cate20Intent | undefined {
  if (!isRecord(value) || value.network !== network ||
      value.id !== `${txid}:1` || value.txid !== txid || value.anchorVout !== 1 ||
      !isAccount(value.seller) || typeof value.ticker !== 'string' ||
      !tickerPattern.test(value.ticker) ||
      !isDecimal(value.amount, true, maxUint128) ||
      !isDecimal(value.priceCatemoto, true, maxUint64) ||
      !isDecimal(value.nonce, false, maxUint64) ||
      !isHeight(value.expiryHeight) || !isHeight(value.acceptedHeight) ||
      !isHeight(value.scannedHeight) || !isHash(value.scannedHash) ||
      !isHeight(value.tip) || !isHeight(value.confirmations) ||
      !isHeight(value.intentActivationHeight) ||
      value.acceptedHeight < value.intentActivationHeight ||
      value.expiryHeight <= value.acceptedHeight ||
      value.scannedHeight < value.acceptedHeight ||
      value.tip < value.scannedHeight ||
      value.confirmations !== value.scannedHeight - value.acceptedHeight + 1)
    return undefined;

  const base: Cate20IntentBase = {
    network, id: value.id, txid: value.txid, anchorVout: 1,
    seller: value.seller, ticker: value.ticker, amount: value.amount,
    priceCatemoto: value.priceCatemoto, nonce: value.nonce,
    expiryHeight: value.expiryHeight, acceptedHeight: value.acceptedHeight,
    scannedHeight: value.scannedHeight, scannedHash: value.scannedHash,
    tip: value.tip, confirmations: value.confirmations,
    intentActivationHeight: value.intentActivationHeight,
  };
  if (value.status === 'filled') {
    if (!isHash(value.fillTxid) || !isHeight(value.filledHeight) ||
        !isAccount(value.buyer) || value.filledHeight < base.acceptedHeight ||
        value.filledHeight > base.expiryHeight || value.filledHeight > base.scannedHeight)
      return undefined;
    return { ...base, status: 'filled', fillTxid: value.fillTxid,
      filledHeight: value.filledHeight, buyer: value.buyer };
  }
  if (value.fillTxid !== undefined || value.filledHeight !== undefined ||
      value.buyer !== undefined) return undefined;
  if (value.status === 'accepted' && base.scannedHeight <= base.expiryHeight ||
      value.status === 'expired' && base.scannedHeight > base.expiryHeight)
    return { ...base, status: value.status };
  return undefined;
}

const intentFailure = (code: Cate20IntentLookupErrorCode): Cate20IntentFailure => {
  const keys: Record<Cate20IntentLookupErrorCode, Cate20IntentLookupErrorKey> = {
    invalid_intent_id: 'cate20-intent.invalid-id',
    intent_not_found: 'cate20-intent.not-found',
    relay_starting: 'cate20-intent.relay-starting',
    relay_sync_failed: 'cate20-intent.relay-sync-failed',
    invalid_intent_response: 'cate20-intent.invalid-response',
    relay_unavailable: 'cate20-intent.relay-unavailable',
    unsupported_network: 'cate20-intent.unsupported-network',
  };
  return { kind: 'error', code, errorKey: keys[code] };
};

export async function cate20Intent(chain: ChainNameEnum, txid: string, signal?: AbortSignal): Promise<Cate20IntentLookupResult> {
  const network = cate20DexNetwork(chain);
  if (!network)
    return intentFailure('unsupported_network');
  if (!isHash(txid)) return intentFailure('invalid_intent_id');
  let response: Response;
  try {
    const url = `${endpoint(chain).relay}/intent/${txid}`;
    response = await (signal ? fetch(url, { signal }) : fetch(url));
  } catch {
    return intentFailure('relay_unavailable');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return intentFailure('invalid_intent_response');
  }
  if (!response.ok) {
    if (isRecord(body) &&
        (response.status === 400 && body.error === 'invalid_intent_id' ||
         response.status === 404 && body.error === 'intent_not_found' ||
         response.status === 503 && body.error === 'relay_starting' ||
         response.status === 503 && body.error === 'relay_sync_failed'))
      return intentFailure(body.error);
    return intentFailure('invalid_intent_response');
  }
  const intent = parseCate20Intent(body, txid, network);
  return intent ? { kind: 'intent', intent } : intentFailure('invalid_intent_response');
}

export type Cate20RelayStatusResult =
  | { kind: 'relayStatus'; status: Extract<Cate20RelayStatus, { kind: 'ready' }> }
  | Cate20IntentFailure;

export async function cate20RelayStatus(chain: ChainNameEnum): Promise<Cate20RelayStatusResult> {
  const network = cate20DexNetwork(chain);
  if (!network)
    return intentFailure('unsupported_network');
  let response: Response;
  try {
    response = await fetch(`${endpoint(chain).relay}/status`);
  } catch {
    return intentFailure('relay_unavailable');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return intentFailure('invalid_intent_response');
  }
  if (!response.ok) {
    if (isRecord(body) && response.status === 503 &&
        (body.error === 'relay_starting' || body.error === 'relay_sync_failed'))
      return intentFailure(body.error);
    return intentFailure('invalid_intent_response');
  }
  if (!isRecord(body) || body.network !== network || typeof body.genesis !== 'string' ||
      body.genesis !== dexGenesis[network] ||
      !isHeight(body.scannedHeight) || !isHeight(body.tip) ||
      body.scannedHeight > body.tip || !isHash(body.scannedHash) ||
      !isHeight(body.intentActivationHeight) ||
      body.intentActivationHeight > body.scannedHeight)
    return intentFailure('invalid_intent_response');
  return { kind: 'relayStatus', status: { kind: 'ready', network,
    genesis: body.genesis, scannedHeight: body.scannedHeight, tip: body.tip,
    scannedHash: body.scannedHash, intentActivationHeight: body.intentActivationHeight } };
}

export type Cate20Token = { ticker: string; amount: string; decimals: number };
export type Cate20ActiveIntent = { ticker: string; txid: string; expiryHeight: number };
export type Cate20Account = {
  network: string;
  address: string;
  protocolVersion?: 3;
  scannedHeight: number;
  tip: number;
  nextNonce: string;
  tokens: Cate20Token[];
  activeIntents?: Cate20ActiveIntent[];
};

export async function cate20Accounts(chain: ChainNameEnum, addresses: string[]): Promise<Cate20Account[]> {
  const { relay, network } = endpoint(chain);
  return Promise.all(addresses.map(async address => {
    const response = await fetch(`${relay}/balance/${encodeURIComponent(address)}`);
    if (!response.ok) throw new Error('Token indexer is unavailable.');
    const account: Cate20Account = await response.json();
    if (account.network !== network || account.address !== address ||
        (account.protocolVersion !== undefined && account.protocolVersion !== 3) ||
        !Number.isSafeInteger(account.scannedHeight) || !Number.isSafeInteger(account.tip) ||
        !/^\d+$/.test(account.nextNonce) || !Array.isArray(account.tokens))
      throw new Error('Token indexer returned invalid data.');
    for (const token of account.tokens) {
      if (!/^(?:[a-z0-9]{1,8}|[A-Z]{1,8})$/.test(token.ticker) || !/^\d+$/.test(token.amount) ||
          !Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 18)
        throw new Error('Token indexer returned invalid data.');
    }
    if (account.activeIntents !== undefined) {
      if (!Array.isArray(account.activeIntents)) throw new Error('Token indexer returned invalid data.');
      for (const intent of account.activeIntents) {
        if (!isRecord(intent) || typeof intent.ticker !== 'string' ||
            typeof intent.txid !== 'string' || !tickerPattern.test(intent.ticker) || !txidPattern.test(intent.txid) ||
            !isHeight(intent.expiryHeight))
          throw new Error('Token indexer returned invalid data.');
      }
    }
    return account;
  }));
}

export async function cate20TickerAvailability(chain: ChainNameEnum, address: string, ticker: string): Promise<boolean> {
  const { relay, network } = endpoint(chain);
  if (!/^[A-Z]{1,8}$/.test(ticker)) throw new Error('Invalid ticker.');
  const response = await fetch(`${relay}/balance/${encodeURIComponent(address)}?ticker=${ticker}`);
  if (!response.ok) throw new Error('Token indexer is unavailable.');
  const result = await response.json();
  if (result.network !== network || result.address !== address || result.protocolVersion !== 3 ||
      !Number.isSafeInteger(result.scannedHeight) || !Number.isSafeInteger(result.tip) ||
      result.scannedHeight < result.tip || typeof result.tickerAvailable !== 'boolean')
    throw new Error('Ticker availability is not ready.');
  return result.tickerAvailable;
}

export async function catecashTransparentBalance(chain: ChainNameEnum, address: string): Promise<bigint> {
  const { explorer } = endpoint(chain);
  const response = await fetch(`${explorer}/api/address/${encodeURIComponent(address)}`);
  if (!response.ok) throw new Error('Transparent balance is unavailable.');
  const result = await response.json();
  const balance = result.balance;
  if (result.address !== address || result.unit !== 'catemoto' ||
      !(typeof balance === 'string' && /^\d+$/.test(balance) ||
        typeof balance === 'number' && Number.isSafeInteger(balance) && balance >= 0))
    throw new Error('Explorer returned an invalid transparent balance.');
  return BigInt(balance);
}

export async function cate20Balances(chain: ChainNameEnum, addresses: string[]): Promise<{
  height: number;
  tip: number;
  tokens: Cate20Token[];
}> {
  const balances = await cate20Accounts(chain, addresses);
  const totals = new Map<string, Cate20Token>();
  for (const balance of balances) for (const token of balance.tokens) {
    const prior = totals.get(token.ticker);
    if (prior && prior.decimals !== token.decimals) throw new Error('Token decimals changed.');
    totals.set(token.ticker, { ...token, amount: String(BigInt(prior?.amount ?? '0') + BigInt(token.amount)) });
  }
  return { height: Math.min(...balances.map(balance => balance.scannedHeight)),
    tip: Math.max(...balances.map(balance => balance.tip)),
    tokens: [...totals.values()].sort((a, b) => a.ticker.localeCompare(b.ticker)) };
}

export function formatTokenAmount(amount: string, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const units = BigInt(amount);
  const fraction = String(units % scale).padStart(decimals, '0').replace(/0+$/, '');
  return `${units / scale}${fraction ? '.' + fraction : ''}`;
}

export function parseTokenAmount(text: string, decimals: number): bigint | undefined {
  if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isInteger(decimals) ||
      decimals < 0 || decimals > 18) return undefined;
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > decimals) return undefined;
  const units = BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, '0') || '0');
  return units > 0n && units < 2n ** 128n ? units : undefined;
}
