const INDEXER = 'https://scan-devnet.catecash.com/api/tokens';

type Token = { ticker: string; amount: string; decimals: number };
type Balance = {
  network: string;
  address: string;
  scannedHeight: number;
  tip: number;
  tokens: Token[];
};

export async function cate20Balances(addresses: string[]): Promise<{
  height: number;
  tip: number;
  tokens: Token[];
}> {
  const balances = await Promise.all(addresses.map(async address => {
    const response = await fetch(`${INDEXER}/${encodeURIComponent(address)}`);
    if (!response.ok) throw new Error('Token indexer is unavailable.');
    const balance: Balance = await response.json();
    if (balance.network !== 'devnet' || balance.address !== address ||
        !Number.isSafeInteger(balance.scannedHeight) || !Number.isSafeInteger(balance.tip) ||
        !Array.isArray(balance.tokens)) throw new Error('Token indexer returned invalid data.');
    return balance;
  }));
  const totals = new Map<string, Token>();
  for (const balance of balances) for (const token of balance.tokens) {
    if (!/^[a-z0-9]{1,8}$/.test(token.ticker) || !/^\d+$/.test(token.amount) ||
        !Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 18)
      throw new Error('Token indexer returned invalid data.');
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
