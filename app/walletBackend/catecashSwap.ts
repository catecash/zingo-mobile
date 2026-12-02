import { Buffer } from 'buffer';
import * as Keychain from 'react-native-keychain';
import { sha256 } from '@noble/hashes/sha2.js';
import RPCModule from '@app/RPCModule';
import { buildGetOptions, buildSetOptions } from '@app/utils/keychainOptions';
import {
  acceptSwap, claimSwap, mainnetSwapAddress, minimumPostSol, postSwap, readSwapOrder, recoverSwap,
  verifyMatchedSwap, verifyOpenSwap,
} from './solanaSwap';
import { validOfferAtoms } from './swapAmount';
import { solanaBalances } from './solanaWallet';

const GATEWAY = 'https://wallet.catecash.com';
const GENESIS = '050bf7476db81684aeb38337fc931bd8bc4480fde43fb0a14fef172f85c5c323';
const CHAIN = 'catecash-mainnet';
const LEGACY_ATOMS = '100000000';
const BLOCKS_SIX_HOURS = 864;
const CATE_FEE = 10_000n;
const HEX_32 = /^[0-9a-f]{64}$/;
const formatSol = (lamports: bigint) => {
  const fraction = String(lamports % 1_000_000_000n).padStart(9, '0').replace(/0+$/, '');
  return `${lamports / 1_000_000_000n}${fraction ? '.' + fraction : ''}`;
};
const isRecord = (input: unknown): input is Record<string, unknown> => typeof input === 'object' && input !== null;

export type MakerSwap = {
  role: 'maker'; orderId: string; orderAddress: string; secretHex: string;
  secretHash: string; makerCateClaimKey: string; cateAddress: string;
  expiry: number; tokenRefundTime: number; cateAtoms?: string;
};
export type TakerSwap = {
  role: 'taker'; orderId: string; orderAddress: string; secretHash: string;
  makerCateClaimKey: string; cateAddress: string; refundKey: string; refundHeight: number;
  fundingHex: string; fundingTxid: string; refundHex: string; refundTxid: string;
  redeemScriptHex: string; lockScriptHex: string; lockAddress: string; cateAtoms?: string;
};
export type CateSwap = MakerSwap | TakerSwap;

export function swapAtoms(record: CateSwap): bigint {
  return BigInt(record.cateAtoms ?? LEGACY_ATOMS);
}

function validSwap(raw: unknown): raw is CateSwap {
  if (!isRecord(raw) || !HEX_32.test(String(raw.orderId)) ||
      typeof raw.orderAddress !== 'string' || !HEX_32.test(String(raw.secretHash)) ||
      typeof raw.makerCateClaimKey !== 'string' || typeof raw.cateAddress !== 'string') return false;
  if (raw.cateAtoms !== undefined &&
      (typeof raw.cateAtoms !== 'string' || !/^[0-9]+$/.test(raw.cateAtoms) ||
      !validOfferAtoms(BigInt(raw.cateAtoms)))) return false;
  if (raw.role === 'maker') return HEX_32.test(String(raw.secretHex)) &&
    Number.isSafeInteger(raw.expiry) && Number.isSafeInteger(raw.tokenRefundTime);
  return raw.role === 'taker' && typeof raw.refundKey === 'string' &&
    Number.isSafeInteger(raw.refundHeight) && typeof raw.fundingHex === 'string' &&
    HEX_32.test(String(raw.fundingTxid)) && typeof raw.refundHex === 'string' &&
    HEX_32.test(String(raw.refundTxid)) && typeof raw.redeemScriptHex === 'string' &&
    typeof raw.lockScriptHex === 'string' && typeof raw.lockAddress === 'string';
}

function service(walletId: string) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(walletId)) throw new Error('Invalid wallet ID.');
  return `catecash.swap.${walletId}`;
}

export async function savedSwaps(walletId: string): Promise<CateSwap[]> {
  const key = service(walletId);
  const entry = await Keychain.getGenericPassword(buildGetOptions(key, 'SILENT_SECURE'));
  if (!entry) return [];
  if (entry.username !== 'catecash-swap' || entry.service !== key) throw new Error('Swap recovery storage changed.');
  const parsed: unknown = JSON.parse(entry.password);
  if (!Array.isArray(parsed) || !parsed.every(validSwap)) throw new Error('Swap recovery storage is damaged.');
  return parsed;
}

async function saveSwap(walletId: string, swap: CateSwap) {
  const key = service(walletId), current = await savedSwaps(walletId);
  if (current.some(record => record.orderAddress === swap.orderAddress)) {
    throw new Error('A recovery record for this order already exists.');
  }
  const stored = await Keychain.setGenericPassword('catecash-swap', JSON.stringify([...current, swap]),
    buildSetOptions(key, 'SILENT_SECURE'));
  if (!stored) throw new Error('Swap recovery record could not be saved.');
}

type GatewayStatus = { height: number };
type Utxo = { txid: string; index: number; value: string; script_hex: string; height: number; coinbase: boolean };
type CateTx = { txid: string; confirmations: number; height: number; raw_hex: string;
  vin: { txid: string; vout: number; script_sig_hex: string }[];
  vout: { index: number; value: string; script_hex: string }[] };

async function gateway(path: string): Promise<Record<string, unknown>> {
  const response = await fetch(GATEWAY + path);
  if (!response.ok) throw new Error(`Catecash gateway returned HTTP ${response.status}.`);
  const body: unknown = await response.json();
  if (!isRecord(body) || body.chain !== CHAIN || body.genesis !== GENESIS ||
      !Number.isSafeInteger(body.height)) throw new Error('Catecash gateway chain changed.');
  return body;
}

async function tip(): Promise<GatewayStatus> {
  const body = await gateway('/status');
  return { height: Number(body.height) };
}

async function spendable(address: string): Promise<{ height: number; coins: Utxo[] }> {
  const body = await gateway('/utxos/' + encodeURIComponent(address));
  if (body.address !== address || !Array.isArray(body.utxos)) throw new Error('Catecash UTXO response changed.');
  const coins: Utxo[] = [];
  for (const coin of body.utxos) {
    if (!isRecord(coin) || !HEX_32.test(String(coin.txid)) || !Number.isSafeInteger(coin.index) ||
        !Number.isSafeInteger(coin.height) || typeof coin.script_hex !== 'string' ||
        typeof coin.value !== 'string' || !/^[0-9]+$/.test(coin.value) || typeof coin.coinbase !== 'boolean') {
      throw new Error('Catecash UTXO data changed.');
    }
    if (!coin.coinbase) coins.push({ txid: String(coin.txid), index: Number(coin.index),
      value: coin.value, script_hex: coin.script_hex, height: Number(coin.height), coinbase: false });
  }
  return { height: Number(body.height), coins };
}

async function transaction(txid: string): Promise<CateTx> {
  if (!HEX_32.test(txid)) throw new Error('Invalid Catecash transaction ID.');
  const body = await gateway('/tx/' + txid);
  if (body.txid !== txid || !Number.isSafeInteger(body.confirmations) ||
      typeof body.raw_hex !== 'string' || !Array.isArray(body.vin) || !Array.isArray(body.vout)) {
    throw new Error('Catecash transaction response changed.');
  }
  const vin: CateTx['vin'] = [], vout: CateTx['vout'] = [];
  for (const input of body.vin) {
    if (!isRecord(input) || typeof input.txid !== 'string' || !Number.isSafeInteger(input.vout) ||
        typeof input.script_sig_hex !== 'string') throw new Error('Catecash input changed.');
    vin.push({ txid: input.txid, vout: Number(input.vout), script_sig_hex: input.script_sig_hex });
  }
  for (const output of body.vout) {
    if (!isRecord(output) || !Number.isSafeInteger(output.index) || typeof output.value !== 'string' ||
        typeof output.script_hex !== 'string') throw new Error('Catecash output changed.');
    vout.push({ index: Number(output.index), value: output.value, script_hex: output.script_hex });
  }
  return { txid, confirmations: Number(body.confirmations), height: Number(body.height),
    raw_hex: body.raw_hex, vin, vout };
}

async function fundingMissing(txid: string): Promise<boolean> {
  const response = await fetch(GATEWAY + '/tx/' + txid);
  if (response.status === 404) return true;
  if (!response.ok) throw new Error(`Catecash gateway returned HTTP ${response.status}.`);
  return false;
}

async function addressTxids(address: string, start: number, end: number): Promise<string[]> {
  if (end - start > 10_000) throw new Error('Swap scan interval is too long.');
  const body = await gateway(`/address-txids/${encodeURIComponent(address)}?start=${start}&end=${end}`);
  if (body.address !== address || body.start !== start || body.end !== end ||
      !Array.isArray(body.txids) || !body.txids.every(txid => typeof txid === 'string' && HEX_32.test(txid))) {
    throw new Error('Catecash swap index changed.');
  }
  return body.txids;
}

async function broadcast(raw: string, expected: string): Promise<string> {
  if (!/^(?:[0-9a-f]{2})+$/.test(raw) || !HEX_32.test(expected)) throw new Error('Signed CATE transaction is invalid.');
  const response = await fetch(GATEWAY + '/broadcast', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ raw_hex: raw, chain: CHAIN, genesis: GENESIS }) });
  if (!response.ok) throw new Error(`Catecash broadcast returned HTTP ${response.status}.`);
  const body: unknown = await response.json();
  if (!isRecord(body) || body.txid !== expected || body.chain !== CHAIN || body.genesis !== GENESIS) {
    throw new Error('Catecash broadcast ID changed.');
  }
  return expected;
}

async function cateAddresses(): Promise<string[]> {
  const raw = await RPCModule.getTransparentAddressesInfo();
  const addresses: unknown = JSON.parse(raw);
  if (!Array.isArray(addresses)) throw new Error('Catecash addresses are unavailable.');
  const external = addresses.filter(entry => isRecord(entry) && entry.scope === 'external' &&
    typeof entry.encoded_address === 'string').map(entry => String(entry.encoded_address));
  if (!external.length) {
    throw new Error('This wallet has no transparent Catecash address.');
  }
  return external;
}

async function firstCateAddress(): Promise<string> {
  return (await cateAddresses())[0];
}

async function secret(): Promise<string> {
  const value = await RPCModule.catecashSwapSecret();
  if (!HEX_32.test(value)) throw new Error('Native swap randomness failed.');
  return value;
}

async function ensureOfferFunding(cateAtoms: bigint): Promise<void> {
  const balances = await solanaBalances('mainnet');
  if (balances.catecoin < cateAtoms) {
    throw new Error('Not enough Catecoin in this Solana wallet for that offer. No new transaction was sent.');
  }
  const neededSol = await minimumPostSol();
  if (balances.sol < neededSol) {
    throw new Error(`Not enough SOL. This wallet has ${formatSol(balances.sol)} SOL; ` +
      `posting needs at least ${formatSol(neededSol)} SOL for account rent, fees, and the wallet reserve. ` +
      'Add SOL to the address in Send → Solana account → Receive. No transaction was sent.');
  }
}

export async function makeOffer(walletId: string, cateAtoms: bigint): Promise<MakerSwap> {
  if (!validOfferAtoms(cateAtoms)) throw new Error('Offer amount is out of range.');
  await ensureOfferFunding(cateAtoms);
  const cateAddress = await firstCateAddress();
  const [orderId, secretHex, makerCateClaimKey] = await Promise.all([
    secret(), secret(), RPCModule.catecashSwapPublicKey(cateAddress),
  ]);
  const secretHash = Buffer.from(sha256(Buffer.from(secretHex, 'hex'))).toString('hex');
  const now = Math.floor(Date.now() / 1000), expiry = now + 2 * 60 * 60 + 60;
  const tokenRefundTime = expiry + 6 * 60 * 60 + 15 * 60;
  const orderAddress = await mainnetSwapAddress(orderId);
  const record: MakerSwap = { role: 'maker', orderId, orderAddress, secretHex,
    secretHash, makerCateClaimKey, cateAddress, expiry, tokenRefundTime,
    cateAtoms: cateAtoms.toString() };
  await saveSwap(walletId, record);
  const posted = await postSwap(orderId, makerCateClaimKey, secretHash, expiry, tokenRefundTime, cateAtoms);
  if (posted.orderAddress !== orderAddress) throw new Error('Posted order address changed.');
  return record;
}

export async function prepareTake(walletId: string, orderAddress: string): Promise<TakerSwap> {
  const order = await verifyOpenSwap(orderAddress);
  let selected: { cateAddress: string; utxos: { height: number; coins: Utxo[] }; coin: Utxo } | undefined;
  for (const cateAddress of await cateAddresses()) {
    const utxos = await spendable(cateAddress);
    const coin = utxos.coins.filter(candidate => BigInt(candidate.value) >= order.cateAtoms + CATE_FEE &&
      utxos.height - candidate.height + 1 >= 10)
      .sort((left, right) => BigInt(left.value) < BigInt(right.value) ? -1 : 1)[0];
    if (coin && (!selected || BigInt(coin.value) < BigInt(selected.coin.value))) {
      selected = { cateAddress, utxos, coin };
    }
  }
  if (!selected) throw new Error('A confirmed transparent CATE output must cover the offer and fee.');
  const { cateAddress, utxos, coin } = selected;
  const refundHeight = utxos.height + BLOCKS_SIX_HOURS;
  const raw = await RPCModule.catecashSwapPrepare(cateAddress, JSON.stringify({ network: 'mainnet',
    maker_claim_key_hex: order.makerCateClaimKey, secret_hash_hex: order.secretHash,
    cate_atoms: Number(order.cateAtoms), tip_height: utxos.height, refund_height: refundHeight,
    tx_expiry_height: refundHeight + 5000, entropy_hex: await secret(), utxo: coin }));
  const prepared: unknown = JSON.parse(raw);
  if (!isRecord(prepared) || typeof prepared.funding_hex !== 'string' ||
      !HEX_32.test(String(prepared.funding_txid)) || typeof prepared.refund_hex !== 'string' ||
      !HEX_32.test(String(prepared.refund_txid)) || typeof prepared.taker_refund_key_hex !== 'string' ||
      typeof prepared.redeem_script_hex !== 'string' || typeof prepared.lock_script_hex !== 'string' ||
      typeof prepared.lock_address !== 'string') throw new Error('Native CATE refund preparation failed.');
  const record: TakerSwap = { role: 'taker', orderId: order.id, orderAddress,
    secretHash: order.secretHash, makerCateClaimKey: order.makerCateClaimKey, cateAddress,
    refundKey: prepared.taker_refund_key_hex, refundHeight,
    fundingHex: prepared.funding_hex, fundingTxid: String(prepared.funding_txid),
    refundHex: prepared.refund_hex, refundTxid: String(prepared.refund_txid),
    redeemScriptHex: prepared.redeem_script_hex,
    lockScriptHex: prepared.lock_script_hex, lockAddress: prepared.lock_address,
    cateAtoms: order.cateAtoms.toString() };
  await saveSwap(walletId, record);
  return record;
}

function push(bytes: Uint8Array, start: number) {
  let length = bytes[start], offset = start + 1;
  if (length === 0x4c) { length = bytes[offset]; offset++; }
  if (!Number.isSafeInteger(length) || length < 1 || offset + length > bytes.length) {
    throw new Error('CATE claim script is malformed.');
  }
  return { data: bytes.slice(offset, offset + length), next: offset + length };
}

async function revealedSecret(record: TakerSwap): Promise<string | undefined> {
  const funding = await transaction(record.fundingTxid);
  if (funding.confirmations < 10 || funding.vout[0]?.value !== swapAtoms(record).toString() ||
      funding.vout[0].script_hex !== record.lockScriptHex) return undefined;
  const chain = await tip();
  const txids = await addressTxids(record.lockAddress, funding.height, chain.height);
  for (const txid of txids) {
    if (txid === record.fundingTxid) continue;
    const claim = await transaction(txid);
    if (claim.confirmations < 3) continue;
    const input = claim.vin.find(candidate => candidate.txid === record.fundingTxid && candidate.vout === 0);
    if (!input) continue;
    const script = Uint8Array.from(Buffer.from(input.script_sig_hex, 'hex'));
    try {
      const signature = push(script, 0), preimage = push(script, signature.next);
      if (signature.data.at(-1) !== 1 || preimage.data.length !== 32 || script[preimage.next] !== 0x51) continue;
      const redeem = push(script, preimage.next + 1);
      const found = Buffer.from(preimage.data).toString('hex');
      if (redeem.next === script.length && Buffer.from(redeem.data).toString('hex') === record.redeemScriptHex &&
          Buffer.from(sha256(preimage.data)).toString('hex') === record.secretHash) return found;
    } catch { continue; }
  }
  return undefined;
}

export async function continueSwap(record: CateSwap): Promise<string> {
  const order = await readSwapOrder(record.orderAddress);
  if (!order && record.role === 'maker') {
    if (record.expiry <= Date.now() / 1000 + 2 * 60 * 60) throw new Error('Saved offer posting window expired.');
    await ensureOfferFunding(swapAtoms(record));
    const posted = await postSwap(record.orderId, record.makerCateClaimKey,
      record.secretHash, record.expiry, record.tokenRefundTime, swapAtoms(record));
    return `Offer posted: ${posted.orderAddress}`;
  }
  if (!order || order.id !== record.orderId || order.secretHash !== record.secretHash ||
      order.makerCateClaimKey !== record.makerCateClaimKey ||
      order.cateAtoms !== swapAtoms(record) || order.tokenAtoms !== swapAtoms(record)) {
    throw new Error('Onchain swap terms changed.');
  }
  if (record.role === 'maker') {
    if (order.status === 0) return `Share this offer address: ${record.orderAddress}`;
    if (order.status === 2) return 'Offer settled.';
    if (order.status === 3 || order.status === 4) return 'Catecoin recovered.';
    if (Date.now() / 1000 >= order.tokenRefundTime) {
      return `Catecoin refund: ${await recoverSwap(record.orderAddress, record.orderId, 'refund')}`;
    }
    const matched = await verifyMatchedSwap(record.orderAddress);
    const lockRaw = await RPCModule.catecashSwapLock(JSON.stringify({ network: 'mainnet',
      maker_claim_key_hex: record.makerCateClaimKey, taker_refund_key_hex: matched.cateRefundKey,
      secret_hash_hex: record.secretHash, refund_height: matched.cateRefundHeight }));
    const lock: unknown = JSON.parse(lockRaw);
    if (!isRecord(lock) || typeof lock.lock_address !== 'string' || typeof lock.lock_script_hex !== 'string') {
      throw new Error('CATE lock terms changed.');
    }
    const utxos = await spendable(lock.lock_address);
    const coin = utxos.coins.find(candidate => candidate.value === swapAtoms(record).toString() &&
      candidate.script_hex === lock.lock_script_hex);
    if (!coin) return 'Waiting for the CATE lock.';
    if (utxos.height - coin.height + 1 < 10 || utxos.height >= matched.cateRefundHeight - 20) {
      return 'Waiting for the safe CATE claim window.';
    }
    const funding = await transaction(coin.txid);
    if (funding.confirmations < 10 || funding.vout[0]?.script_hex !== lock.lock_script_hex) {
      throw new Error('CATE funding confirmation changed.');
    }
    const claimRaw = await RPCModule.catecashSwapClaim(record.cateAddress, JSON.stringify({ network: 'mainnet',
      taker_refund_key_hex: matched.cateRefundKey, swap_secret_hex: record.secretHex,
      funding_hex: funding.raw_hex, cate_atoms: Number(swapAtoms(record)), refund_height: matched.cateRefundHeight,
      tx_expiry_height: utxos.height + 5000 }));
    const claim: unknown = JSON.parse(claimRaw);
    if (!isRecord(claim) || !HEX_32.test(String(claim.claim_txid)) ||
        typeof claim.claim_hex !== 'string' || claim.funding_txid !== coin.txid ||
        claim.lock_address !== lock.lock_address) throw new Error('CATE claim changed.');
    return `CATE claim: ${await broadcast(claim.claim_hex, String(claim.claim_txid))}`;
  }
  if (order.status === 0) {
    await verifyOpenSwap(record.orderAddress);
    await acceptSwap(record.orderAddress, record.refundKey, record.refundHeight);
    return `CATE lock: ${await broadcast(record.fundingHex, record.fundingTxid)}`;
  }
  if (order.status === 2) return 'Swap settled.';
  if (![1, 4].includes(order.status) || order.cateRefundKey !== record.refundKey ||
      order.cateRefundHeight !== record.refundHeight) throw new Error('Accepted swap terms changed.');
  const chain = await tip();
  if (await fundingMissing(record.fundingTxid)) {
    if (order.status !== 1 || chain.height >= record.refundHeight - 60 ||
        Date.now() / 1000 >= order.expiry - 15 * 60) {
      throw new Error('The safe CATE funding window has closed.');
    }
    return `CATE lock: ${await broadcast(record.fundingHex, record.fundingTxid)}`;
  }
  const revealed = await revealedSecret(record);
  if (revealed && order.status === 1) return `Catecoin received: ${await claimSwap(record.orderAddress, revealed)}`;
  if (chain.height >= record.refundHeight) return `CATE refund: ${await broadcast(record.refundHex, record.refundTxid)}`;
  return 'Waiting for the maker to claim CATE.';
}

export async function cancelOffer(record: MakerSwap): Promise<string> {
  return recoverSwap(record.orderAddress, record.orderId, 'cancel');
}
