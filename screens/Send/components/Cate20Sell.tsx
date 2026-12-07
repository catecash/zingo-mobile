import React, { useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO, cate20DexListedIntent, cate20DexReady } from '@app/services/cate20Dex';
import { cate20Accounts, formatTokenAmount, parseTokenAmount, type Cate20Account } from '@app/services/cate20';
import { space8, space16 } from '@app/theme';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';
import TradeError from '@screens/Cate20Dex/TradeError';
import type { DexTradeFailure } from '@screens/Cate20Dex/TradeError';

const MIN_ANCHOR_CATEMOTO = 1000n;
const MAX_CATEMOTO = 2n ** 64n - 1n;
const DEFAULT_EXPIRY_BLOCKS = 100;
const DECIMAL = /^[1-9][0-9]*$/;

const catemoto = (text: string) => DECIMAL.test(text) &&
  BigInt(text) <= MAX_CATEMOTO;

type SellerAccounts = {
  walletId: string;
  chain: ChainNameEnum;
  owners: string;
  state: 'ready' | 'error';
  accounts: Cate20Account[];
};

export default function Cate20Sell({ initialTicker, onClose }: {
  initialTicker: string;
  onClose: () => void;
}) {
  const { addresses, createCate20DexIntent, signCate20DexOffer, readOnly, translate, walletChainName, walletId } = useContext(ContextAppLoaded);
  const owners = addresses?.filter(address => address.addressKind === AddressKindEnum.t)
    .map(address => address.address) ?? [];
  const ownersKey = owners.join('\n');
  const walletKey = `${walletId}:${walletChainName}:${ownersKey}`;
  const latestWallet = useRef(walletKey);
  latestWallet.current = walletKey;
  const [snapshot, setSnapshot] = useState<SellerAccounts>();
  const [ticker, setTicker] = useState(initialTicker);
  const [source, setSource] = useState('');
  const [amount, setAmount] = useState('');
  const [price, setPrice] = useState('');
  const [expiry, setExpiry] = useState('');
  const [anchor, setAnchor] = useState(CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DexTradeFailure>();
  const [txid, setTxid] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [tradeState, setTradeState] = useState<'pending' | 'accepted' | 'open'>('pending');
  const [listingStarted, setListingStarted] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [priceTouched, setPriceTouched] = useState(false);
  const [expiryTouched, setExpiryTouched] = useState(false);
  const [reviewIssue, setReviewIssue] = useState<'balance-changed' | 'relay-stale'>();
  const t = (key: string) => translate(`cate20-dex-sell.${key}`) as string;

  useEffect(() => {
    let active = true;
    setSnapshot(undefined);
    if (walletChainName === ChainNameEnum.catecashDevnetChainName) {
      cate20Accounts(walletChainName, ownersKey ? ownersKey.split('\n') : []).then(accounts => {
        if (active) setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
          state: 'ready', accounts });
      }).catch(() => {
        if (active) setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
          state: 'error', accounts: [] });
      });
    } else {
      setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
        state: 'error', accounts: [] });
    }
    return () => { active = false; };
  }, [walletId, walletChainName, ownersKey]);

  useEffect(() => {
    if (!txid || tradeState !== 'pending') return;
    let active = true;
    const check = async () => {
      const result = await cate20DexReady(walletChainName, txid);
      if (active && result.kind === 'readyIntent') setTradeState('accepted');
    };
    check().catch(() => {});
    const timer = setInterval(() => { check().catch(() => {}); }, 10000);
    return () => { active = false; clearInterval(timer); };
  }, [txid, tradeState, walletChainName]);

  const listOffer = async () => {
    if (!txid || !selected || tradeState !== 'accepted' || busy || readOnly) return;
    setBusy(true);
    setFailure(undefined);
    try {
      if (!listingStarted) {
        const listing = await cate20DexListedIntent(walletChainName, txid);
        if (listing.kind === 'error') { setFailure({ code: listing.code }); return; }
        setListingStarted(true);
      }
      const sent = await signCate20DexOffer({ chain: walletChainName, source: selected.address, id: txid });
      if (sent.kind === 'error') { setFailure({ errorKey: sent.errorKey }); return; }
      if (sent.receipt.kind === 'error') { setFailure({ code: sent.receipt.code }); return; }
      setTradeState('open');
    } catch { setFailure({ code: 'Unknown' }); }
    finally { setBusy(false); }
  };

  const current = snapshot?.walletId === walletId && snapshot.chain === walletChainName &&
    snapshot.owners === ownersKey ? snapshot : undefined;
  const accounts = current?.state === 'ready' ? current.accounts : [];
  const tickers = [...new Set(accounts.flatMap(account => account.tokens
    .filter(token => BigInt(token.amount) > 0n).map(token => token.ticker)))];
  const selectedTicker = tickers.includes(ticker) ? ticker : tickers[0];
  const sources = accounts.filter(account => account.tokens.some(token =>
    token.ticker === selectedTicker && BigInt(token.amount) > 0n));
  const selected = sources.find(account => account.address === source) ?? sources[0];
  const token = selected?.tokens.find(entry => entry.ticker === selectedTicker);

  useEffect(() => {
    if (current?.state !== 'ready') return;
    if (ticker !== selectedTicker) setTicker(selectedTicker ?? '');
    if (source !== selected?.address) setSource(selected?.address ?? '');
  }, [current, ticker, selectedTicker, source, selected?.address]);
  const units = token ? parseTokenAmount(amount.trim(), token.decimals) : undefined;
  const expiryHeight = expiry || String((selected?.tip ?? 0) + DEFAULT_EXPIRY_BLOCKS);
  const parsedExpiry = Number(expiryHeight);
  const amountValid = !!units && !!token && units <= BigInt(token.amount);
  const expiryValid = DECIMAL.test(expiryHeight) && Number.isSafeInteger(parsedExpiry) &&
    parsedExpiry > (selected?.tip ?? 0) && parsedExpiry <= 0xffffffff;
  const valid = walletChainName === ChainNameEnum.catecashDevnetChainName &&
    !!selected && !!token && selected.scannedHeight === selected.tip &&
    amountValid && catemoto(price.trim()) &&
    catemoto(anchor.trim()) && BigInt(anchor.trim()) >= MIN_ANCHOR_CATEMOTO &&
    expiryValid && !readOnly && !busy && !txid && !uncertain;

  const review = async () => {
    if (!valid || !selected || !token || !units) return;
    const seller = selected.address;
    setBusy(true);
    setReviewIssue(undefined);
    try {
      const refreshed = await cate20Accounts(walletChainName, ownersKey ? ownersKey.split('\n') : []);
      if (latestWallet.current !== walletKey) return;
      setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
        state: 'ready', accounts: refreshed });
      const account = refreshed.find(entry => entry.address === seller);
      const balance = account?.tokens.find(entry => entry.ticker === selectedTicker);
      if (!account || !balance || balance.decimals !== token.decimals ||
          BigInt(balance.amount) < units) {
        setReviewIssue('balance-changed');
      } else if (account.scannedHeight !== account.tip) {
        setReviewIssue('relay-stale');
      } else if (parsedExpiry <= account.tip) {
        setReviewIssue('balance-changed');
      } else {
        setFailure(undefined);
        setReviewing(true);
      }
    } catch {
      if (latestWallet.current === walletKey)
        setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
          state: 'error', accounts: [] });
    } finally {
      if (latestWallet.current === walletKey) setBusy(false);
    }
  };

  const submit = async () => {
    if (!valid || !selected || !units) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const sent = await createCate20DexIntent({
        chain: walletChainName,
        source: selected.address,
        ticker: selectedTicker,
        amount: String(units),
        priceCatemoto: price.trim(),
        expiryHeight: parsedExpiry,
        anchorCatemoto: anchor.trim(),
      });
      if (sent.kind === 'error') {
        setFailure({ errorKey: sent.errorKey });
      } else if (sent.receipt.kind === 'error') {
        setFailure({ code: sent.receipt.code });
        if (sent.receipt.code === 'broadcast_unknown') setUncertain(true);
      } else {
        setTxid(sent.receipt.txid);
        setTradeState('pending');
      }
    } catch {
      setFailure({ code: 'Unknown' });
    } finally {
      setBusy(false);
    }
  };

  return <View style={{ gap: space16 }}>
    <Button variant="text" title={t('back')} onPress={reviewing ? () => setReviewing(false) : onClose}
      disabled={busy} testID="cate20.dex.sell.back" />
    <Text variant="subtitle">{reviewing ? t('review-title') : t('title')}</Text>
    {!current ? <Text variant="bodySmall" testID="cate20.dex.sell.loading">{t('loading')}</Text> :
      current.state === 'error' ? <Text variant="bodySmall" tone="warning"
        testID="cate20.dex.sell.error">{t('balances-unavailable')}</Text> :
      tickers.length === 0 ? <Text variant="bodySmall" testID="cate20.dex.sell.empty">
        {t('no-tokens')}</Text> : txid ? <>
      <Text variant="body">{t('submitted')}</Text>
      <Text variant="address" selectable>{txid}</Text>
      <Text variant="bodySmall" tone="muted">{tradeState === 'pending' ? t('confirmation') :
        tradeState === 'open' ? t('offer-open') : t('intent-ready')}</Text>
      {tradeState === 'accepted' && <Button variant="primary" title={t('list-offer')}
        onPress={() => { listOffer(); }} busy={busy} disabled={busy || readOnly} testID="cate20.dex.sell.list" />}
      {failure && <TradeError failure={failure} />}
    </> : reviewing ? <>
      <Text variant="bodyStrong">{amount} {selectedTicker}</Text>
      <Text variant="bodySmall">{t('price')}: {price.trim()} catemoto</Text>
      <Text variant="bodySmall">{t('expiry')}: {expiryHeight}</Text>
      <Text variant="bodySmall" tone="muted">{t('seller')}</Text>
      <Text variant="address">{selected?.address}</Text>
      <TextField label={t('anchor')} value={anchor} onChangeText={setAnchor}
        keyboardType="number-pad" helper={t('anchor-help')}
        error={anchor.length > 0 && (!catemoto(anchor.trim()) || BigInt(anchor.trim()) < MIN_ANCHOR_CATEMOTO)
          ? t('anchor-invalid') : undefined}
        testID="cate20.dex.sell.anchor" />
      <Text variant="bodySmall" tone="muted">{t('fee')}</Text>
      {failure && <TradeError failure={failure} />}
      <Button variant="primary" title={t('submit')} onPress={() => { submit(); }}
        disabled={!valid} busy={busy} testID="cate20.dex.sell.submit" />
    </> : <>
      <Text variant="bodySmall" tone="muted">{t('devnet-only')}</Text>
      <Text variant="bodySmall" tone="muted">{t('token')}</Text>
      <View style={{ gap: space8 }}>
        {tickers.map(entry => <Button key={entry} variant={entry === selectedTicker ? 'primary' : 'secondary'}
          title={entry} onPress={() => { setTicker(entry); setSource(''); }}
          testID={`cate20.dex.sell.token.${entry}`} />)}
      </View>
      <Text variant="bodySmall" tone="muted">{t('seller')}</Text>
      <View style={{ gap: space8 }}>
        {sources.map(account => {
          const balance = account.tokens.find(entry => entry.ticker === selectedTicker)!;
          const display = `${formatTokenAmount(balance.amount, balance.decimals)} ${selectedTicker}`;
          return <Button key={account.address}
            variant={account.address === selected?.address ? 'primary' : 'secondary'}
            title={`${account.address.slice(0, 10)}…${account.address.slice(-8)} · ${display}`}
            accessibilityLabel={`${account.address}, ${display}`}
            onPress={() => setSource(account.address)}
            testID={`cate20.dex.sell.address.${account.address}`} />;
        })}
      </View>
      <TextField label={t('amount')} value={amount} onChangeText={text => { setAmount(text); setAmountTouched(true); }}
        keyboardType="decimal-pad" helper={token ? `${t('available')}: ${formatTokenAmount(token.amount, token.decimals)}` : undefined}
        error={amountTouched && !amountValid ? t('amount-invalid') : undefined}
        testID="cate20.dex.sell.amount" />
      <TextField label={t('price')} value={price} onChangeText={text => { setPrice(text); setPriceTouched(true); }}
        keyboardType="number-pad" helper={t('price-help')}
        error={priceTouched && !catemoto(price.trim()) ? t('price-invalid') : undefined}
        testID="cate20.dex.sell.price" />
      <TextField label={t('expiry')} value={expiryHeight} onChangeText={text => { setExpiry(text); setExpiryTouched(true); }}
        keyboardType="number-pad" helper={t('expiry-help')}
        error={expiryTouched && !expiryValid ? t('expiry-invalid') : undefined}
        testID="cate20.dex.sell.expiry" />
      {selected && selected.scannedHeight < selected.tip &&
        <Text variant="bodySmall" tone="warning">{t('relay-stale')}</Text>}
      {readOnly && <Text variant="bodySmall" tone="warning">{t('read-only')}</Text>}
      {reviewIssue && <Text variant="bodySmall" tone="warning" testID="cate20.dex.sell.review-error">
        {t(reviewIssue)}</Text>}
      <Button variant="primary" title={t('review')} onPress={() => { review(); }}
        disabled={!valid} busy={busy} testID="cate20.dex.sell.review" />
    </>}
  </View>;
}
