import { getPublicKey, sign, etc } from '@noble/ed25519';
import { hmac } from '@noble/hashes/hmac.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { concatBytes } from '@noble/hashes/utils.js';
import {
  address,
  blockhash,
  createClient,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageLoadedAccountsDataSizeLimit,
  signatureBytes,
  signTransactionMessageWithSigners,
} from '@solana/kit';
import type { TransactionPartialSigner } from '@solana/kit';
import { signer } from '@solana/kit-plugin-signer';
import { solanaRpc } from '@solana/kit-plugin-rpc';
import { systemProgram } from '@solana-program/system';
import { token2022Program, TOKEN_2022_PROGRAM_ADDRESS } from '@solana-program/token-2022';
import { fetchWallet } from '@app/walletBackend/utils/walletUtils';

const clusters = {
  devnet: {
    rpc: 'https://api.devnet.solana.com',
    genesis: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
    mint: '2HRmb6QN45SNNG3uxfqSSZS9cHQNu9iLyUUvTMpazm3t',
  },
  mainnet: {
    rpc: 'https://api.mainnet-beta.solana.com',
    genesis: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    mint: '4kShvfhLCUbNHbiG1PoYyi5e318jrUBtj3HSxqtRpump',
  },
} as const;

export type SolanaCluster = keyof typeof clusters;
export type SolanaAsset = 'SOL' | 'Catecoin';

etc.sha512Sync = (...parts) => sha512(concatBytes(...parts));
const encoder = new TextEncoder();

export function ensureNativeDigest() {
  if ('isSecureContext' in globalThis) return;
  Object.defineProperty(globalThis, 'isSecureContext', { value: true, configurable: true });
  const digest = async (algorithm: string, input: ArrayBuffer) => {
    if (algorithm !== 'SHA-256') throw new Error('Unsupported Solana digest.');
    return Uint8Array.from(sha256(new Uint8Array(input))).buffer;
  };
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: { subtle: { digest } }, configurable: true });
  else if (typeof globalThis.crypto.subtle?.digest !== 'function') {
    Object.defineProperty(globalThis.crypto, 'subtle', { value: { digest }, configurable: true });
  }
}

function keyFromPhrase(phrase: string): Uint8Array {
  const mnemonic = pbkdf2(sha512, phrase.normalize('NFKD'), 'mnemonic', { c: 2048, dkLen: 64 });
  let node = hmac(sha512, encoder.encode('ed25519 seed'), mnemonic);
  mnemonic.fill(0);
  for (const part of [44, 501, 0, 0]) {
    const index = part + 0x80000000;
    const input = concatBytes(new Uint8Array([0]), node.slice(0, 32),
      new Uint8Array([Math.floor(index / 16777216), Math.floor(index / 65536) % 256,
        Math.floor(index / 256) % 256, index % 256]));
    const next = hmac(sha512, node.slice(32), input);
    node.fill(0); input.fill(0); node = next;
  }
  const key = node.slice(0, 32);
  node.fill(0);
  return key;
}

export async function currentSigner(): Promise<TransactionPartialSigner> {
  const wallet = await fetchWallet(false);
  if (!wallet?.seed) throw new Error('The Catecash recovery phrase is unavailable.');
  const key = keyFromPhrase(wallet.seed);
  const owner = address(getBase58Decoder().decode(getPublicKey(key)));
  return { address: owner, signTransactions: async transactions => {
    try { return transactions.map(transaction => ({ [owner]: signatureBytes(sign(transaction.messageBytes.slice(), key)) })); }
    finally { key.fill(0); }
  } };
}

export async function rpc(cluster: SolanaCluster, method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(clusters[cluster].rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  if (!response.ok) throw new Error(`Solana RPC returned HTTP ${response.status}.`);
  const body = await response.json();
  if (body.error) {
    const code = Number.isSafeInteger(body.error.code) ? ` (${body.error.code})` : '';
    const detail = typeof body.error.message === 'string' ? `: ${body.error.message.slice(0, 240)}` : '';
    const simulation = body.error.data?.err;
    const reason = simulation === undefined || simulation === null ? '' :
      ` · ${JSON.stringify(simulation).slice(0, 180)}`;
    throw new Error(`Solana RPC rejected ${method}${code}${detail}${reason}`);
  }
  if (body.result === undefined) throw new Error(`Solana RPC returned no result for ${method}.`);
  return body.result;
}

export async function verifyCluster(cluster: SolanaCluster) {
  if (await rpc(cluster, 'getGenesisHash', []) !== clusters[cluster].genesis) throw new Error('Solana RPC returned the wrong network.');
}

export function amountUnits(input: string, decimals: number): bigint {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(input)) throw new Error('Enter a positive amount.');
  const [whole, fraction = ''] = input.split('.');
  if (fraction.length > decimals) throw new Error(`Amount has more than ${decimals} decimal places.`);
  const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals - fraction.length)) || '0');
  if (units < 1n || units > 18446744073709551615n) throw new Error('Amount is out of range.');
  return units;
}

export async function solanaReceiveAddress(): Promise<string> {
  const wallet = await fetchWallet(false);
  if (!wallet?.seed) throw new Error('The Catecash recovery phrase is unavailable.');
  const key = keyFromPhrase(wallet.seed);
  try { return address(getBase58Decoder().decode(getPublicKey(key))); }
  finally { key.fill(0); }
}

export async function solanaBalances(cluster: SolanaCluster) {
  const owner = await solanaReceiveAddress();
  await verifyCluster(cluster);
  const [solResponse, tokenResponse] = await Promise.all([
    rpc(cluster, 'getBalance', [owner, { commitment: 'confirmed' }]),
    rpc(cluster, 'getTokenAccountsByOwner', [owner, { mint: clusters[cluster].mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
  ]);
  const sol = solResponse as { value: number };
  if (!Number.isSafeInteger(sol.value) || sol.value < 0) throw new Error('Solana RPC returned an invalid SOL balance.');
  const tokens = tokenResponse as { value: { account: { owner: string; data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] };
  const catecoin = tokens.value.reduce((sum, token) => {
    if (token.account.owner !== TOKEN_2022_PROGRAM_ADDRESS) throw new Error('Unexpected Catecoin token program.');
    return sum + BigInt(token.account.data.parsed.info.tokenAmount.amount);
  }, 0n);
  return { sol: BigInt(sol.value), catecoin };
}

export async function sendSolana(cluster: SolanaCluster, asset: SolanaAsset, recipient: string, amount: string, expectedOwner: string) {
  const authority = await currentSigner();
  if (authority.address !== expectedOwner) throw new Error('The active wallet changed.');
  const destination = address(recipient);
  if (destination === authority.address) throw new Error('Choose another recipient.');
  const units = amountUnits(amount, asset === 'SOL' ? 9 : 6);
  await verifyCluster(cluster);
  if (asset === 'Catecoin') ensureNativeDigest();
  const client = createClient().use(signer(authority)).use(solanaRpc({ rpcUrl: clusters[cluster].rpc }))
    .use(systemProgram()).use(token2022Program());
  const plan = asset === 'SOL'
    ? client.system.instructions.transferSol({ source: authority, destination, amount: units })
    : client.token2022.instructions.transferToATA({ mint: address(clusters[cluster].mint), authority,
        recipient: destination, amount: units, decimals: 6 });
  if (asset === 'Catecoin') {
    const mint = (await rpc(cluster, 'getAccountInfo', [clusters[cluster].mint, { encoding: 'jsonParsed', commitment: 'confirmed' }])) as {
      value?: { owner: string; data: { parsed: { type: string; info: { decimals: number } } } };
    };
    if (mint.value?.owner !== TOKEN_2022_PROGRAM_ADDRESS || mint.value.data.parsed.type !== 'mint' ||
        mint.value.data.parsed.info.decimals !== 6) throw new Error('The pinned Catecoin mint is unavailable or has changed.');
  }
  const message = await plan.planTransaction();
  const latest = (await rpc(cluster, 'getLatestBlockhash', [{ commitment: 'finalized' }])) as {
    value: { blockhash: string; lastValidBlockHeight: number };
  };
  const lifetime = { blockhash: blockhash(latest.value.blockhash), lastValidBlockHeight: BigInt(latest.value.lastValidBlockHeight) };
  const ready = setTransactionMessageLoadedAccountsDataSizeLimit(64 * 1024 * 1024,
    setTransactionMessageComputeUnitLimit(1_400_000,
      setTransactionMessageLifetimeUsingBlockhash(lifetime, message)));
  const signed = await signTransactionMessageWithSigners(ready);
  const wire = getBase64EncodedWireTransaction(signed);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const signature = await rpc(cluster, 'sendTransaction', [wire,
        { encoding: 'base64', skipPreflight: false, preflightCommitment: 'finalized' }]);
      if (typeof signature !== 'string') throw new Error('Solana RPC returned an invalid transaction signature.');
      return signature;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('"BlockhashNotFound"')) throw error;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 750));
    }
  }
  throw new Error('Solana RPC could not find the recent blockhash. Try again.');
}
