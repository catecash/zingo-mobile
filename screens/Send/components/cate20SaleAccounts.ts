import type { Cate20Account, Cate20Token } from '@app/services/cate20';

const positive = (token: Cate20Token) => BigInt(token.amount) > 0n;

function heldToken(account: Cate20Account, ticker: string) {
  return account.tokens.find(token => token.ticker === ticker && positive(token));
}

export function sellerOptions(accounts: readonly Cate20Account[], ticker: string | undefined, source: string | undefined) {
  const tickers = [...new Set(accounts.flatMap(account =>
    account.tokens.filter(positive).map(token => token.ticker)))];
  const selectedTicker = ticker === undefined || tickers.includes(ticker) ? ticker : tickers[0];
  const sources = selectedTicker ? accounts.filter(account => heldToken(account, selectedTicker)) : [];
  const selected = source === '' ? sources[0] : sources.find(account => account.address === source);
  const token = selected && selectedTicker ? heldToken(selected, selectedTicker) : undefined;
  return { tickers, selectedTicker, sources, selected, token };
}

type SellerBalance =
  | { ok: true; balance: Cate20Token }
  | { ok: false; issue: 'address-unavailable' | 'token-unavailable' | 'decimals-changed' | 'insufficient-balance' };

export function checkSellerBalance(
  accounts: readonly Cate20Account[],
  seller: string,
  ticker: string,
  decimals: number,
  units: bigint,
): SellerBalance {
  const account = accounts.find(entry => entry.address === seller);
  if (!account) return { ok: false, issue: 'address-unavailable' };
  const balance = heldToken(account, ticker);
  if (!balance) return { ok: false, issue: 'token-unavailable' };
  if (balance.decimals !== decimals) return { ok: false, issue: 'decimals-changed' };
  if (BigInt(balance.amount) < units) return { ok: false, issue: 'insufficient-balance' };
  return { ok: true, balance };
}
