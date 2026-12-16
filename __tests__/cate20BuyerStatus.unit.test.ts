import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChainNameEnum } from '@app/AppState';
import { checkBuyerStatus } from '@app/services/cate20BuyerStatus';
import {
  buyerFillKey, clearBuyerFill, loadBuyerFill, reserveBuyerFill, saveBuyerFill,
} from '@app/services/cate20BuyerStore';
import { cate20DexOfferDetails, type Cate20DexSignedIntentOffer } from '@app/services/cate20Dex';
import { sellerOfferHash } from '@app/services/cate20SellerStore';

jest.mock('@app/services/cate20Dex', () => ({
  ...jest.requireActual('@app/services/cate20Dex'), cate20DexOfferDetails: jest.fn(),
}));

const chain = ChainNameEnum.catecashDevnetChainName;
const wallet = 'buyer-a';
const id = 'ab'.repeat(32);
const txid = 'cd'.repeat(32);
const buyer = '12'.repeat(20);
const seller = '34'.repeat(20);
const hash = 'ef'.repeat(32);
const terms = { ticker: 'CAT', amount: '10000000000000000', priceCatemoto: '1000', nonce: '0', expiryHeight: 200 };
const coin = { txid: Array(32).fill(0xab), vout: 1, pubkey: [2], script_sig: [42], value_zat: 2000 };
const offer: Cate20DexSignedIntentOffer = {
  seller: [coin, { ...coin, vout: 2 }], intent_txid: coin.txid, intent_record: [], fill_record: [],
  payout_zat: 5000, expiry_height: terms.expiryHeight,
};
const fill = { ...terms, id, txid, buyer, seller, uncertain: false, feeCatemoto: '1000', offerHash: sellerOfferHash(offer) };
const accepted = {
  ...terms, txid: id, id: id + ':1', anchorVout: 1, seller, network: 'devnet', acceptedHeight: 95,
  scannedHeight: 100, scannedHash: hash, tip: 100, confirmations: 6, status: 'accepted', intentActivationHeight: 1,
} as const;
const settled = { ...accepted, status: 'filled', buyer, fillTxid: txid, filledHeight: 100 };
const payment = {
  txid, blockhash: hash, confirmations: 1, vin: [{ txid: id, vout: 1 }, {}, {}],
  vout: [{ n: 0, valueZat: 5000, scriptPubKey: { hex: `76a914${seller}88ac` } },
    { n: 1, valueZat: 0, scriptPubKey: { hex: `6a2b43415453020201${id}00000001` } }],
};
const relayTip = { height: 100, hash, source: 'relay' };
const detail = jest.mocked(cate20DexOfferDetails);
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const disk = new Map<string, string>();

beforeEach(() => {
  disk.clear();
  jest.mocked(AsyncStorage.getItem).mockImplementation(async key => disk.get(key) ?? null);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, json) => { disk.set(key, json); });
  jest.mocked(AsyncStorage.removeItem).mockImplementation(async key => { disk.delete(key); });
});

afterEach(() => jest.restoreAllMocks());

test('Tests that a concurrent buyer submission reserves only one fill and persists public fields.', async () => {
  const signed = { ...fill, rawHex: 'deadbeef', secret: 'private' };
  await expect(Promise.all([reserveBuyerFill(chain, wallet, signed), reserveBuyerFill(chain, wallet, signed)]))
    .resolves.toEqual([true, false]);
  await expect(loadBuyerFill(chain, wallet)).resolves.toEqual({ ...fill, uncertain: true });
  await expect(loadBuyerFill(chain, 'buyer-b')).resolves.toBeUndefined();
  await expect(loadBuyerFill(ChainNameEnum.catecashTestnetChainName, wallet)).resolves.toBeUndefined();
  await saveBuyerFill(chain, wallet, fill);
  await expect(loadBuyerFill(chain, wallet)).resolves.toEqual(fill);
  expect(disk.get(buyerFillKey(chain, wallet))).not.toContain('deadbeef');
});

test('Tests that a late receipt cannot overwrite or delete a different fill.', async () => {
  await reserveBuyerFill(chain, wallet, fill);
  const other = { ...fill, txid: '01'.repeat(32) };
  await expect(saveBuyerFill(chain, wallet, other)).rejects.toThrow();
  await clearBuyerFill(chain, wallet, other);
  await expect(loadBuyerFill(chain, wallet)).resolves.toMatchObject({ txid });
  await clearBuyerFill(chain, wallet, fill);
  await expect(saveBuyerFill(chain, wallet, fill)).rejects.toThrow();
  await expect(loadBuyerFill(chain, wallet)).resolves.toBeUndefined();
});

test('Tests that damaged storage prevents the next reservation.', async () => {
  disk.set(buyerFillKey(chain, wallet), JSON.stringify({ ...fill, txid: 'bad' }));
  await expect(reserveBuyerFill(chain, wallet, fill)).rejects.toThrow();
});

function setup(status: 'broadcast' | 'pending_relay' | 'complete' | 'submitting' | 'relay_inert' | 'expired',
  relay: unknown, tx: unknown = payment) {
  const confirmations = ['broadcast', 'submitting', 'expired'].includes(status) ? 0 : 1;
  const receipt = status === 'submitting' || status === 'expired' ? {} : { txid, buyer };
  detail.mockResolvedValueOnce({ kind: 'offerDetail', data: { id, seller, intent: accepted, offer,
    status, relayTip, confirmations, ...receipt } });
  return jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(reply({ id, status, confirmations, txid: receipt.txid ?? null, relayTip }))
    .mockResolvedValueOnce(reply(relay))
    .mockResolvedValueOnce(reply(tx));
}

test('Tests that completion requires exact relay accounting for the signed fill.', async () => {
  const fetcher = setup('complete', settled);
  const { signal } = new AbortController();
  await expect(checkBuyerStatus(chain, fill, 100, signal)).resolves.toEqual({ kind: 'complete', confirmations: 1 });
  expect(detail).toHaveBeenCalledWith(chain, id, signal);
  for (const [, options] of fetcher.mock.calls) expect(options?.signal).toBe(signal);
});

test('Tests that an unknown broadcast recovers by local transaction ID after a restart.', async () => {
  await reserveBuyerFill(chain, wallet, fill);
  const saved = await loadBuyerFill(chain, wallet);
  if (!saved) throw new Error('Missing fill');
  setup('submitting', settled);
  await expect(checkBuyerStatus(chain, saved, 100)).resolves.toEqual({ kind: 'complete', confirmations: 1 });
});

test.each([
  ['broadcast', accepted, { txid, confirmations: 0 }, 'broadcast'],
  ['pending_relay', accepted, payment, 'pending_relay'],
  ['complete', accepted, payment, 'error'],
  ['complete', { ...settled, fillTxid: 'fe'.repeat(32) }, payment, 'failed'],
  ['complete', { ...settled, buyer: 'ab'.repeat(20) }, payment, 'failed'],
  ['complete', { ...settled, priceCatemoto: '1001' }, payment, 'error'],
  ['complete', { ...settled, tip: 101 }, payment, 'error'],
  ['complete', settled, { ...payment, blockhash: '77'.repeat(32) }, 'error'],
  ['complete', settled, { ...payment, confirmations: 0 }, 'error'],
  ['complete', settled, { ...payment, vout: [] }, 'error'],
  ['relay_inert', accepted, payment, 'failed'],
  ['expired', { ...accepted, scannedHeight: 200, tip: 200, confirmations: 106 }, { txid, confirmations: 0 }, 'failed'],
] as const)('Tests that a %s response honors the relay and payment evidence %j %j.', async (status, relay, tx, kind) => {
  setup(status, relay, tx);
  await expect(checkBuyerStatus(chain, fill, 100)).resolves.toMatchObject({ kind });
});

test('Tests that a different stored offer hash prevents completion.', async () => {
  setup('complete', settled);
  await expect(checkBuyerStatus(chain, { ...fill, offerHash: 'ff'.repeat(32) }, 100))
    .resolves.toMatchObject({ code: 'invalid_response' });
});

test.each([[hash, 'complete'], ['91'.repeat(32), 'error']])(
  'Tests that recovery checks the canonical relay block hash %s after multiple confirmations.', async (head, kind) => {
    const relay = { ...settled, filledHeight: 99 };
    setup('submitting', relay, { ...payment, confirmations: 2, blockhash: '88'.repeat(32) })
      .mockResolvedValueOnce(reply({ height: relay.tip, hash: head }));
    await expect(checkBuyerStatus(chain, { ...fill, uncertain: true }, 100)).resolves.toMatchObject({ kind });
  },
);
