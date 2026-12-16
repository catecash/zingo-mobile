import type { Cate20Account } from '@app/services/cate20';

const MAX_HEIGHT = 0xffffffff;
const DEFAULT_EXPIRY_BLOCKS = 100;

export function sellerHeight(accounts: readonly Cate20Account[], walletTip: number, expiry: string | undefined) {
  const tip = accounts.reduce((highest, account) => Math.max(highest, account.tip), walletTip);
  const relayStale = accounts.some(account => account.scannedHeight !== tip || account.tip !== tip);
  const expiryHeight = expiry ?? String(Math.min(tip + DEFAULT_EXPIRY_BLOCKS, MAX_HEIGHT));
  const parsedExpiry = Number(expiryHeight);
  const expiryValid = /^[1-9][0-9]{0,9}$/.test(expiryHeight) && parsedExpiry > tip && parsedExpiry <= MAX_HEIGHT;
  return { tip, expiryHeight, parsedExpiry, expiryValid, relayStale };
}
