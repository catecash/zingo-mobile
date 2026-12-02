import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  AccountRole, address, appendTransactionMessageInstructions, blockhash,
  createTransactionMessage, getBase58Decoder, getBase58Encoder,
  getBase64EncodedWireTransaction, getProgramDerivedAddress,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from '@solana/kit';
import type { TransactionPartialSigner } from '@solana/kit';
import {
  findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstruction,
  TOKEN_2022_PROGRAM_ADDRESS,
} from '@solana-program/token-2022';
import { currentSigner, ensureNativeDigest, rpc, solanaReceiveAddress, verifyCluster } from './solanaWallet';
import { MIN_OFFER_ATOMS, MAX_OFFER_ATOMS, validOfferAtoms } from './swapAmount';

const PROGRAM = '6AgT9VcmLgLESMxqAGXyt82U8FMf68YmgBLSf5azsbZH';
const MINT = '4kShvfhLCUbNHbiG1PoYyi5e318jrUBtj3HSxqtRpump';
const GENESIS = '050bf7476db81684aeb38337fc931bd8bc4480fde43fb0a14fef172f85c5c323';
const PROGRAM_HASH = '15c7744ca6cdd2ebb88148109d98aa7d7af4ec327f911a4b216fcd1e2b9e8479';
const AUTHORITY = '2UxeCco8B2DxhQDYEG3EG3b38MVZ4RYZNv4HMSjr2oEA';
const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';
const ORDER_SIZE = 360;
const TOKEN_ACCOUNT_SIZE = 165;
const POST_FEE_BUFFER = 100_000n;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const bytes = (input: string) => Uint8Array.from(Buffer.from(input, 'hex'));
const base58 = (input: Uint8Array) => getBase58Decoder().decode(input);
const from58 = (input: string) => getBase58Encoder().encode(input).slice();
const isRecord = (input: unknown): input is Record<string, unknown> => typeof input === 'object' && input !== null;

export type SwapOrder = {
  status: number;
  id: string;
  maker: string;
  mint: string;
  vault: string;
  cateGenesis: string;
  cateAtoms: bigint;
  tokenAtoms: bigint;
  makerCateClaimKey: string;
  secretHash: string;
  expiry: number;
  tokenRefundTime: number;
  taker: string;
  takerTokenAccount: string;
  cateRefundKey: string;
  cateRefundHeight: number;
};

function accountBytes(input: unknown, owner: string, size: number, exact = true): Uint8Array {
  if (!isRecord(input) || input.owner !== owner || !Array.isArray(input.data) ||
      typeof input.data[0] !== 'string' || input.data[1] !== 'base64') {
    throw new Error('Solana account owner or encoding changed.');
  }
  const raw = Uint8Array.from(Buffer.from(input.data[0], 'base64'));
  if (exact ? raw.length !== size : raw.length < size) throw new Error('Solana account size changed.');
  return raw;
}

function accountResponse(input: unknown): { value: unknown; slot: number } {
  if (!isRecord(input) || !isRecord(input.context) || !Number.isSafeInteger(input.context.slot)) {
    throw new Error('Solana account response is invalid.');
  }
  return { value: input.value, slot: Number(input.context.slot) };
}

function orderBytes(raw: Uint8Array): SwapOrder {
  if (raw.length !== ORDER_SIZE) throw new Error('Swap order size changed.');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let offset = 0;
  const take = (count: number) => { const chunk = raw.slice(offset, offset + count); offset += count; return chunk; };
  const version = raw[offset++], status = raw[offset++];
  const id = hex(take(32)), maker = base58(take(32)), mint = base58(take(32));
  const vault = base58(take(32)), cateGenesis = hex(take(32));
  const cateAtoms = view.getBigUint64(offset, true); offset += 8;
  const tokenAtoms = view.getBigUint64(offset, true); offset += 8;
  const makerCateClaimKey = hex(take(33)), secretHash = hex(take(32));
  const expiry = Number(view.getBigInt64(offset, true)); offset += 8;
  const tokenRefundTime = Number(view.getBigInt64(offset, true)); offset += 8;
  const taker = base58(take(32)), takerTokenAccount = base58(take(32));
  const cateRefundKey = hex(take(33));
  const cateRefundHeight = view.getUint32(offset, true);
  if (version !== 1 || status > 4 || cateAtoms < MIN_OFFER_ATOMS ||
      cateAtoms > MAX_OFFER_ATOMS || tokenAtoms !== cateAtoms ||
      !/^(02|03)[0-9a-f]{64}$/.test(makerCateClaimKey) || !/[1-9a-f]/.test(secretHash) ||
      (status !== 0 && !/^(02|03)[0-9a-f]{64}$/.test(cateRefundKey))) {
    throw new Error('Swap order terms changed.');
  }
  return { status, id, maker, mint, vault, cateGenesis, cateAtoms, tokenAtoms,
    makerCateClaimKey, secretHash, expiry, tokenRefundTime, taker,
    takerTokenAccount, cateRefundKey, cateRefundHeight };
}

async function pda(seeds: (string | Uint8Array)[]) {
  ensureNativeDigest();
  const [derived] = await getProgramDerivedAddress({ programAddress: address(PROGRAM), seeds });
  return derived;
}

async function addresses(order: SwapOrder, orderAddress: string) {
  const expected = await pda(['order', from58(order.maker), bytes(order.id)]);
  const vault = await pda(['vault', from58(orderAddress)]);
  const authority = await pda(['authority', from58(orderAddress)]);
  const asset = await pda(['asset', from58(MINT)]);
  if (expected !== orderAddress || vault !== order.vault) throw new Error('Swap account derivation changed.');
  return { vault, authority, asset };
}

export async function mainnetSwapAddress(id: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('Invalid swap order ID.');
  const owner = await solanaReceiveAddress();
  return pda(['order', from58(owner), bytes(id)]);
}

export async function minimumPostSol(): Promise<bigint> {
  const rent = async (size: number): Promise<bigint> => {
    const result = await rpc('mainnet', 'getMinimumBalanceForRentExemption',
      [size, { commitment: 'finalized' }]);
    if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < 0) {
      throw new Error('Solana RPC returned an invalid rent amount.');
    }
    return BigInt(result);
  };
  // The swap creates an order account and a Token-2022 vault. The fee payer
  // must remain rent exempt after paying for both accounts and the transaction.
  const [order, vault, payerReserve] = await Promise.all([
    rent(ORDER_SIZE), rent(TOKEN_ACCOUNT_SIZE), rent(0),
  ]);
  return order + vault + payerReserve + POST_FEE_BUFFER;
}

export async function verifySwapProgram(): Promise<void> {
  await verifyCluster('mainnet');
  const program = accountResponse(await rpc('mainnet', 'getAccountInfo', [PROGRAM,
    { encoding: 'base64', commitment: 'finalized' }]));
  const programBytes = accountBytes(program.value, LOADER, 36);
  if (new DataView(programBytes.buffer).getUint32(0, true) !== 2) throw new Error('Swap program loader changed.');
  const programDataAddress = base58(programBytes.slice(4));
  const programData = accountResponse(await rpc('mainnet', 'getAccountInfo', [programDataAddress,
    { encoding: 'base64', commitment: 'finalized', minContextSlot: program.slot }]));
  const programDataBytes = accountBytes(programData.value, LOADER, 45, false);
  if (new DataView(programDataBytes.buffer).getUint32(0, true) !== 3 ||
      programDataBytes[12] !== 1 || base58(programDataBytes.slice(13, 45)) !== AUTHORITY ||
      hex(sha256(programDataBytes.slice(45))) !== PROGRAM_HASH) {
    throw new Error('Mainnet swap program changed.');
  }
}

export async function readSwapOrder(orderAddress: string): Promise<SwapOrder | undefined> {
  address(orderAddress);
  await verifySwapProgram();
  const account = accountResponse(await rpc('mainnet', 'getAccountInfo', [orderAddress,
    { encoding: 'base64', commitment: 'finalized' }]));
  return checkedOrder(orderAddress, account.value);
}

async function checkedOrder(orderAddress: string, account: unknown): Promise<SwapOrder | undefined> {
  if (account === null) return undefined;
  const order = orderBytes(accountBytes(account, PROGRAM, ORDER_SIZE));
  if (order.mint !== MINT || order.cateGenesis !== GENESIS) throw new Error('Swap asset or CATE chain changed.');
  await addresses(order, orderAddress);
  return order;
}

export async function readSwapOrders(orderAddresses: string[]): Promise<Map<string, SwapOrder | undefined>> {
  const result = new Map<string, SwapOrder | undefined>();
  if (orderAddresses.length === 0) return result;
  orderAddresses.forEach(orderAddress => address(orderAddress));
  await verifySwapProgram();
  for (let start = 0; start < orderAddresses.length; start += 100) {
    const batch = orderAddresses.slice(start, start + 100);
    const accounts = accountResponse(await rpc('mainnet', 'getMultipleAccounts', [batch,
      { encoding: 'base64', commitment: 'finalized' }]));
    if (!Array.isArray(accounts.value) || accounts.value.length !== batch.length) {
      throw new Error('Solana returned an incomplete swap status list.');
    }
    for (let i = 0; i < batch.length; i++) {
      result.set(batch[i], await checkedOrder(batch[i], accounts.value[i]));
    }
  }
  return result;
}

function tokenAmount(input: unknown, holder: string | undefined): bigint {
  const raw = accountBytes(input, TOKEN_2022_PROGRAM_ADDRESS, 165, false);
  if (hex(raw.slice(0, 32)) !== hex(from58(MINT)) ||
      (holder && hex(raw.slice(32, 64)) !== hex(from58(holder))) || raw[108] !== 1) {
    throw new Error('Catecoin escrow account changed.');
  }
  return new DataView(raw.buffer, raw.byteOffset).getBigUint64(64, true);
}

export async function verifyOpenSwap(orderAddress: string): Promise<SwapOrder> {
  const order = await readSwapOrder(orderAddress);
  if (!order || order.status !== 0 || order.expiry < Date.now() / 1000 + 65 * 60 ||
      order.tokenRefundTime < order.expiry + 6 * 60 * 60 + 15 * 60) {
    throw new Error('The funded offer is unavailable or near its acceptance deadline.');
  }
  const derived = await addresses(order, orderAddress);
  const accounts = accountResponse(await rpc('mainnet', 'getMultipleAccounts', [[order.vault, derived.asset],
    { encoding: 'base64', commitment: 'finalized' }]));
  if (!Array.isArray(accounts.value) || accounts.value.length !== 2 ||
      tokenAmount(accounts.value[0], derived.authority) !== order.tokenAtoms) {
    throw new Error('The Catecoin escrow is underfunded.');
  }
  const asset = accountBytes(accounts.value[1], PROGRAM, 67);
  if (asset[0] !== 1 || hex(asset.slice(1, 33)) !== hex(from58(MINT)) ||
      hex(asset.slice(33, 65)) !== hex(from58(TOKEN_2022_PROGRAM_ADDRESS)) ||
      asset[65] !== 0 || asset[66] !== 1) throw new Error('Catecoin swaps are disabled.');
  return order;
}

export async function verifyMatchedSwap(orderAddress: string): Promise<SwapOrder> {
  const order = await readSwapOrder(orderAddress);
  if (!order || order.status !== 1 || order.cateRefundHeight < 1 ||
      order.tokenRefundTime <= Date.now() / 1000 + 15 * 60) throw new Error('Matched swap has expired.');
  const derived = await addresses(order, orderAddress);
  const accounts = accountResponse(await rpc('mainnet', 'getMultipleAccounts', [[orderAddress, order.vault,
    order.takerTokenAccount, MINT], { encoding: 'base64', commitment: 'finalized' }]));
  if (!Array.isArray(accounts.value) || accounts.value.length !== 4 ||
      hex(accountBytes(accounts.value[0], PROGRAM, ORDER_SIZE)) !==
      hex(orderBytesToCheck(order)) ||
      tokenAmount(accounts.value[1], derived.authority) < order.tokenAtoms) {
    throw new Error('Matched swap escrow changed.');
  }
  tokenAmount(accounts.value[2], order.taker);
  const mint = accountBytes(accounts.value[3], TOKEN_2022_PROGRAM_ADDRESS, 166, false);
  if (mint[44] !== 6 || mint[45] !== 1 || mint[165] !== 1 ||
      mint.slice(82, 165).some(byte => byte !== 0)) throw new Error('Catecoin mint changed.');
  let extension = 166;
  while (extension < mint.length) {
    if (extension + 4 > mint.length) throw new Error('Catecoin mint extension is malformed.');
    const kind = mint[extension] + mint[extension + 1] * 256;
    const size = mint[extension + 2] + mint[extension + 3] * 256;
    extension += 4;
    if (kind === 0 && size === 0 && mint.slice(extension).every(byte => byte === 0)) break;
    if (![18, 19].includes(kind) || extension + size > mint.length) {
      throw new Error('Catecoin mint extension changed.');
    }
    extension += size;
  }
  return order;
}

function orderBytesToCheck(order: SwapOrder): Uint8Array {
  const raw = new Uint8Array(ORDER_SIZE);
  const view = new DataView(raw.buffer);
  let offset = 0;
  raw[offset++] = 1; raw[offset++] = order.status;
  const put = (input: Uint8Array) => { raw.set(input, offset); offset += input.length; };
  put(bytes(order.id)); put(from58(order.maker)); put(from58(order.mint)); put(from58(order.vault));
  put(bytes(order.cateGenesis)); view.setBigUint64(offset, order.cateAtoms, true); offset += 8;
  view.setBigUint64(offset, order.tokenAtoms, true); offset += 8;
  put(bytes(order.makerCateClaimKey)); put(bytes(order.secretHash));
  view.setBigInt64(offset, BigInt(order.expiry), true); offset += 8;
  view.setBigInt64(offset, BigInt(order.tokenRefundTime), true); offset += 8;
  put(from58(order.taker)); put(from58(order.takerTokenAccount)); put(bytes(order.cateRefundKey));
  view.setUint32(offset, order.cateRefundHeight, true);
  return raw;
}

async function submit(instructions: Parameters<typeof appendTransactionMessageInstructions>[0], authority: TransactionPartialSigner) {
  const latest = await rpc('mainnet', 'getLatestBlockhash', [{ commitment: 'confirmed' }]);
  if (!isRecord(latest) || !isRecord(latest.value) ||
      typeof latest.value.blockhash !== 'string' || !Number.isSafeInteger(latest.value.lastValidBlockHeight)) {
    throw new Error('Solana blockhash response is invalid.');
  }
  const lifetime = { blockhash: blockhash(latest.value.blockhash),
    lastValidBlockHeight: BigInt(Number(latest.value.lastValidBlockHeight)) };
  const message = appendTransactionMessageInstructions(instructions,
    setTransactionMessageLifetimeUsingBlockhash(lifetime,
      setTransactionMessageFeePayerSigner(authority, createTransactionMessage({ version: 0 }))));
  const signed = await signTransactionMessageWithSigners(message);
  const signature = await rpc('mainnet', 'sendTransaction', [getBase64EncodedWireTransaction(signed),
    { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed' }]);
  if (typeof signature !== 'string') throw new Error('Solana signature response is invalid.');
  for (let attempt = 0; attempt < 90; attempt++) {
    const statuses = await rpc('mainnet', 'getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
    if (!isRecord(statuses) || !Array.isArray(statuses.value)) throw new Error('Solana status response is invalid.');
    const status = statuses.value[0];
    if (isRecord(status) && status.err) throw new Error('Solana transaction failed on chain.');
    if (isRecord(status) && status.confirmationStatus === 'finalized') return signature;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Solana finalization timed out. Check the saved swap before retrying.');
}

export async function postSwap(id: string, claimKey: string, secretHash: string,
  expiry: number, refundTime: number, atoms: bigint): Promise<{ orderAddress: string; signature: string }> {
  if (!/^[0-9a-f]{64}$/.test(id) || !/^(02|03)[0-9a-f]{64}$/.test(claimKey) ||
      !/^[0-9a-f]{64}$/.test(secretHash) || expiry < Date.now() / 1000 + 2 * 60 * 60 ||
      refundTime < expiry + 6 * 60 * 60 + 15 * 60 ||
      !validOfferAtoms(atoms)) throw new Error('Offer terms are invalid.');
  await verifySwapProgram();
  const signer = await currentSigner();
  const orderAddress = await pda(['order', from58(signer.address), bytes(id)]);
  const vault = await pda(['vault', from58(orderAddress)]);
  const asset = await pda(['asset', from58(MINT)]);
  const [source] = await findAssociatedTokenPda({ owner: signer.address,
    tokenProgram: address(TOKEN_2022_PROGRAM_ADDRESS), mint: address(MINT) });
  const balance = await rpc('mainnet', 'getTokenAccountBalance', [source, { commitment: 'finalized' }]);
  if (!isRecord(balance) || !isRecord(balance.value) || typeof balance.value.amount !== 'string' ||
      BigInt(balance.value.amount) < atoms) throw new Error('The Catecoin balance is below the offer amount.');
  const payload = new Uint8Array(162), view = new DataView(payload.buffer);
  payload[0] = 0; payload.set(bytes(id), 1); payload.set(bytes(GENESIS), 33);
  view.setBigUint64(65, atoms, true); view.setBigUint64(73, atoms, true);
  payload.set(bytes(claimKey), 81); payload.set(bytes(secretHash), 114);
  view.setBigInt64(146, BigInt(expiry), true); view.setBigInt64(154, BigInt(refundTime), true);
  const signature = await submit([{ programAddress: address(PROGRAM), data: payload, accounts: [
    { address: signer.address, role: AccountRole.WRITABLE_SIGNER },
    { address: address(orderAddress), role: AccountRole.WRITABLE },
    { address: vault, role: AccountRole.WRITABLE },
    { address: source, role: AccountRole.WRITABLE },
    { address: address(MINT), role: AccountRole.READONLY },
    { address: address(TOKEN_2022_PROGRAM_ADDRESS), role: AccountRole.READONLY },
    { address: address('11111111111111111111111111111111'), role: AccountRole.READONLY },
    { address: asset, role: AccountRole.READONLY },
  ] }], signer);
  const posted = await readSwapOrder(orderAddress);
  if (!posted || posted.status !== 0 || posted.id !== id || posted.maker !== signer.address ||
      posted.secretHash !== secretHash || posted.cateAtoms !== atoms ||
      posted.tokenAtoms !== atoms) throw new Error('Posted swap terms changed.');
  return { orderAddress, signature };
}

export async function acceptSwap(orderAddress: string, refundKey: string, refundHeight: number): Promise<string> {
  const order = await verifyOpenSwap(orderAddress);
  if (!/^(02|03)[0-9a-f]{64}$/.test(refundKey) || !Number.isSafeInteger(refundHeight) || refundHeight < 1) {
    throw new Error('CATE refund terms are invalid.');
  }
  const taker = await currentSigner();
  if (taker.address === order.maker) throw new Error('A maker cannot accept their own offer.');
  const [recipient] = await findAssociatedTokenPda({ owner: taker.address,
    tokenProgram: address(TOKEN_2022_PROGRAM_ADDRESS), mint: address(MINT) });
  const createRecipient = getCreateAssociatedTokenIdempotentInstruction({ payer: taker,
    ata: recipient, owner: taker.address, mint: address(MINT), tokenProgram: address(TOKEN_2022_PROGRAM_ADDRESS) });
  const payload = new Uint8Array(38);
  payload[0] = 1; payload.set(bytes(refundKey), 1);
  new DataView(payload.buffer).setUint32(34, refundHeight, true);
  const asset = await pda(['asset', from58(MINT)]);
  const signature = await submit([createRecipient, { programAddress: address(PROGRAM), data: payload, accounts: [
    { address: taker.address, role: AccountRole.READONLY_SIGNER },
    { address: address(orderAddress), role: AccountRole.WRITABLE },
    { address: recipient, role: AccountRole.READONLY },
    { address: asset, role: AccountRole.READONLY },
  ] }], taker);
  const matched = await readSwapOrder(orderAddress);
  if (!matched || matched.status !== 1 || matched.taker !== taker.address ||
      matched.takerTokenAccount !== recipient || matched.cateRefundKey !== refundKey ||
      matched.cateRefundHeight !== refundHeight) throw new Error('Accepted swap terms changed.');
  return signature;
}

export async function claimSwap(orderAddress: string, secret: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('Invalid swap secret.');
  const order = await verifyMatchedSwap(orderAddress);
  const taker = await currentSigner();
  if (order.taker !== taker.address || hex(sha256(bytes(secret))) !== order.secretHash) {
    throw new Error('The revealed secret or taker account changed.');
  }
  const derived = await addresses(order, orderAddress);
  const payload = new Uint8Array(33); payload[0] = 3; payload.set(bytes(secret), 1);
  return submit([{ programAddress: address(PROGRAM), data: payload, accounts: [
    { address: taker.address, role: AccountRole.READONLY_SIGNER },
    { address: address(orderAddress), role: AccountRole.WRITABLE },
    { address: derived.vault, role: AccountRole.WRITABLE },
    { address: address(order.takerTokenAccount), role: AccountRole.WRITABLE },
    { address: address(MINT), role: AccountRole.READONLY },
    { address: derived.authority, role: AccountRole.READONLY },
    { address: address(TOKEN_2022_PROGRAM_ADDRESS), role: AccountRole.READONLY },
    { address: address(order.maker), role: AccountRole.WRITABLE },
    { address: derived.asset, role: AccountRole.READONLY },
  ] }], taker);
}

export async function recoverSwap(orderAddress: string, id: string, mode: 'cancel' | 'refund'): Promise<string> {
  const order = await readSwapOrder(orderAddress);
  const maker = await currentSigner();
  if (!order || order.maker !== maker.address || order.id !== id ||
      (mode === 'cancel' && order.status !== 0) ||
      (mode === 'refund' && (order.status !== 1 || Date.now() / 1000 < order.tokenRefundTime))) {
    throw new Error('This offer cannot be recovered yet.');
  }
  const derived = await addresses(order, orderAddress);
  const [source] = await findAssociatedTokenPda({ owner: maker.address,
    tokenProgram: address(TOKEN_2022_PROGRAM_ADDRESS), mint: address(MINT) });
  return submit([{ programAddress: address(PROGRAM), data: Uint8Array.of(mode === 'cancel' ? 2 : 4), accounts: [
    { address: maker.address, role: AccountRole.READONLY_SIGNER },
    { address: address(orderAddress), role: AccountRole.WRITABLE },
    { address: derived.vault, role: AccountRole.WRITABLE },
    { address: source, role: AccountRole.WRITABLE },
    { address: address(MINT), role: AccountRole.READONLY },
    { address: derived.authority, role: AccountRole.READONLY },
    { address: address(TOKEN_2022_PROGRAM_ADDRESS), role: AccountRole.READONLY },
    { address: maker.address, role: AccountRole.WRITABLE },
    { address: derived.asset, role: AccountRole.READONLY },
  ] }], maker);
}
