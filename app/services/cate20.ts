const INDEXER = 'https://scan-devnet.catecash.com/api/tokens';

export type Cate20Token = { ticker: string; amount: string; decimals: number };
export type Cate20Account = {
  network: string;
  address: string;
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
        !Number.isSafeInteger(account.scannedHeight) || !Number.isSafeInteger(account.tip) ||
        !/^\d+$/.test(account.nextNonce) || !Array.isArray(account.tokens))
      throw new Error('Token indexer returned invalid data.');
    for (const token of account.tokens) {
      if (!/^[a-z0-9]{1,8}$/.test(token.ticker) || !/^\d+$/.test(token.amount) ||
          !Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 18)
        throw new Error('Token indexer returned invalid data.');
    }
    return account;
  }));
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
