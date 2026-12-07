import { ChainNameEnum } from '@app/AppState';

const INDEXER = 'https://relay-devnet.catecash.com/balance';

export type Cate20Token = { ticker: string; amount: string; decimals: number };
export type Cate20Account = {
  network: string;
  address: string;
  protocolVersion?: 3;
  scannedHeight: number;
  tip: number;
  nextNonce: string;
  tokens: Cate20Token[];
};

export async function cate20Accounts(addresses: string[]): Promise<Cate20Account[]> {
  return Promise.all(addresses.map(async address => {
    const response = await fetch(`${INDEXER}/${encodeURIComponent(address)}`);
    if (!response.ok) throw new Error('Token indexer is unavailable.');
    const account: Cate20Account = await response.json();
    if (account.network !== 'devnet' || account.address !== address ||
        (account.protocolVersion !== undefined && account.protocolVersion !== 3) ||
        !Number.isSafeInteger(account.scannedHeight) || !Number.isSafeInteger(account.tip) ||
        !/^\d+$/.test(account.nextNonce) || !Array.isArray(account.tokens))
      throw new Error('Token indexer returned invalid data.');
    for (const token of account.tokens) {
      if (!/^(?:[a-z0-9]{1,8}|[A-Z]{1,8})$/.test(token.ticker) || !/^\d+$/.test(token.amount) ||
          !Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 18)
        throw new Error('Token indexer returned invalid data.');
    }
    return account;
  }));
}

export async function cate20TickerAvailability(chain: ChainNameEnum, address: string, ticker: string): Promise<boolean> {
  if (chain !== ChainNameEnum.catecashDevnetChainName) throw new Error('Use Devnet for token creation.');
  if (!/^[A-Z]{1,8}$/.test(ticker)) throw new Error('Invalid ticker.');
  const response = await fetch(`${INDEXER}/${encodeURIComponent(address)}?ticker=${ticker}`);
  if (!response.ok) throw new Error('Token indexer is unavailable.');
  const result = await response.json();
  if (result.network !== 'devnet' || result.address !== address || result.protocolVersion !== 3 ||
      !Number.isSafeInteger(result.scannedHeight) || !Number.isSafeInteger(result.tip) ||
      result.scannedHeight < result.tip || typeof result.tickerAvailable !== 'boolean')
    throw new Error('Ticker availability is not ready.');
  return result.tickerAvailable;
}

export async function catecashTransparentBalance(chain: ChainNameEnum, address: string): Promise<bigint> {
  if (chain !== ChainNameEnum.catecashDevnetChainName) throw new Error('Use Devnet for token creation.');
  const response = await fetch(`https://scan-devnet.catecash.com/api/address/${encodeURIComponent(address)}`);
  if (!response.ok) throw new Error('Transparent balance is unavailable.');
  const result = await response.json();
  const balance = result.balance;
  if (result.address !== address || result.unit !== 'catemoto' ||
      !(typeof balance === 'string' && /^\d+$/.test(balance) ||
        typeof balance === 'number' && Number.isSafeInteger(balance) && balance >= 0))
    throw new Error('Explorer returned an invalid transparent balance.');
  return BigInt(balance);
}

export async function cate20Balances(addresses: string[]): Promise<{
  height: number;
  tip: number;
  tokens: Cate20Token[];
}> {
  const balances = await cate20Accounts(addresses);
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
