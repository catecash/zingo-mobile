import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO } from '@app/services/cate20Dex';
import { cate20Accounts, formatTokenAmount, parseTokenAmount, type Cate20Account } from '@app/services/cate20';
import type { Cate20DexIntentPreview } from '@app/walletBackend';
import { formatAtomicAmount, formatExactAmount } from '@app/utils/formatAmount';
import { space8, space16 } from '@app/theme';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';
import TradeError from '@screens/Cate20Dex/TradeError';
import type { DexTradeFailure } from '@screens/Cate20Dex/TradeError';

import { checkSellerReadiness, type SellerReadiness } from '@app/services/cate20SellerReadiness';
import type { SellerIntent } from '@app/services/cate20SellerStore';
import { useSellerMonitor } from './useSellerMonitor';
import { sellerHeight } from './cate20SaleHeight';
import { checkSellerBalance, sellerOptions } from './cate20SaleAccounts';

const cate = (atomic: string) => `${formatAtomicAmount(atomic, 8)} CATE`;

function sellerStatus(intent: SellerIntent, status: SellerReadiness | undefined, failed: boolean) {
  if (status?.kind === 'expired' || status?.kind === 'filled') return status.kind;
  if (status?.kind === 'failed') {
    if (status.code === 'spent') return 'spent';
    return status.code === 'relay_inert' ? 'relay-inert' : 'offer-missing';
  }
  if (intent.publicationPending) return 'publication-pending';
  if (status?.kind === 'error' || failed) return 'check-failed';
  if (status?.kind === 'pending_relay') return intent.listed ? 'pending-fill' : 'awaiting-relay';
  if (status?.kind === 'open') return 'offer-open';
  if (status?.kind === 'submitting' || status?.kind === 'broadcast') return status.kind;
  if (intent.listed) return 'offer-checking';
  return status?.kind === 'ready' ? 'intent-ready' : 'confirmation';
}

type SaleReview = {
  preview: Cate20DexIntentPreview;
  decimals: number;
  walletKey: string;
  changes?: string[];
};

function changedFields(previous: Cate20DexIntentPreview, next: Cate20DexIntentPreview) {
  const fields: [keyof Cate20DexIntentPreview, string][] = [
    ['nonce', 'nonce'], ['feeCatemoto', 'fee'], ['requiredCatemoto', 'required'],
    ['fundingTxid', 'funding-txid'], ['fundingVout', 'funding-index'],
    ['fundingCatemoto', 'funding-value'], ['changeCatemoto', 'change'],
  ];
  return fields.filter(([field]) => previous[field] !== next[field]).map(([, label]) => label);
}

const MIN_ANCHOR_CATEMOTO = 1000n;
const MAX_CATEMOTO = 2n ** 64n - 1n;
const DECIMAL = /^[1-9][0-9]{0,19}$/;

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
  const { addresses, info, previewCate20DexIntent, createCate20DexIntent, signCate20DexOffer, readOnly, translate, walletChainName, walletId } = useContext(ContextAppLoaded);
  const owners = addresses?.filter(address => address.addressKind === AddressKindEnum.t)
    .map(address => address.address) ?? [];
  const ownersKey = owners.join('\n');
  const walletKey = JSON.stringify([walletId, walletChainName, ownersKey, readOnly, initialTicker]);
  const generation = useRef(0);
  const latestTip = useRef(info.latestBlock);
  useLayoutEffect(() => { latestTip.current = info.latestBlock; }, [info.latestBlock]);
  const [reload, setReload] = useState(0);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [snapshot, setSnapshot] = useState<SellerAccounts>();
  const [ticker, setTicker] = useState<string | undefined>(initialTicker);
  const [source, setSource] = useState<string | undefined>('');
  const [amount, setAmount] = useState('');
  const [price, setPrice] = useState('');
  const [expiry, setExpiry] = useState<string>();
  const [anchor, setAnchor] = useState(CATE20_DEX_DEFAULT_ANCHOR_CATEMOTO);
  const [saved, setSaved] = useState<SaleReview>();
  const sale = saved?.walletKey === walletKey ? saved : undefined;
  const preview = sale?.preview;
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const busy = preparing || sending;
  const [failure, setFailure] = useState<DexTradeFailure>();
  const monitor = useSellerMonitor(walletId, walletChainName, info.latestBlock);
  const { sale: intent, status } = monitor;
  const txid = intent?.txid;
  const listing = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [priceTouched, setPriceTouched] = useState(false);
  const [reviewIssue, setReviewIssue] = useState<'address-unavailable' | 'token-unavailable' |
    'decimals-changed' | 'insufficient-balance' | 'relay-stale' | 'signing-failed' |
    'read-only' | 'stale-wallet-data' | 'balances-unavailable'>();
  const t = (key: string) => translate(`cate20-dex-sell.${key}`) as string;

  useLayoutEffect(() => {
    setUncertain(false);
    setNeedsRefresh(false);
    setTicker(initialTicker);
    setSource('');
    setAmount('');
    setAmountTouched(false);
    setExpiry(undefined);
    setSaved(undefined);
    setPreparing(false);
    setFailure(undefined);
    setReviewIssue(undefined);
    return () => { generation.current += 1; };
  }, [walletKey, initialTicker]);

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
  }, [walletId, walletChainName, ownersKey, reload]);

  const listingFailure = failure && !('code' in failure &&
    (failure.code === 'broadcast_unknown' || failure.code === 'active_intent')) ? failure : undefined;
  const closed = status?.kind === 'expired' || status?.kind === 'filled' || status?.kind === 'failed';
  const canList = !!intent && !intent.listed && !intent.publicationPending && !listingFailure &&
    status?.kind === 'ready' && status.tip === info.latestBlock &&
    info.latestBlock < intent.expiryHeight && owners.includes(intent.seller) && !readOnly && !busy;

  const listOffer = async () => {
    if (!canList || !intent || listing.current) return;
    const request = generation.current;
    listing.current = true;
    setSending(true);
    setFailure(undefined);
    try {
      const ready = await checkSellerReadiness(walletChainName, intent, status.tip);
      if (generation.current !== request || latestTip.current !== status.tip) return;
      if (ready.kind !== 'ready' || ready.tip !== status.tip) {
        monitor.refresh();
        return;
      }
      const sent = await signCate20DexOffer({ chain: walletChainName, source: intent.seller, id: intent.txid });
      if (generation.current !== request) return;
      if (sent.kind === 'error') {
        setFailure({ errorKey: sent.errorKey });
      } else if (sent.receipt.kind === 'error' && sent.receipt.code !== 'publication_unknown') {
        setFailure({ code: sent.receipt.code });
        monitor.refresh();
      } else {
        monitor.reload();
      }
    } catch {
      if (generation.current === request) {
        setFailure({ code: 'dex_unavailable' });
        monitor.reload();
      }
    } finally {
      listing.current = false;
      setSending(false);
    }
  };

  const current = snapshot?.walletId === walletId && snapshot.chain === walletChainName &&
    snapshot.owners === ownersKey ? snapshot : undefined;
  const accounts = current?.state === 'ready' ? current.accounts : [];
  const { tickers, selectedTicker, sources, selected, token } = sellerOptions(accounts, ticker, source);
  const units = token ? parseTokenAmount(amount.trim(), token.decimals) : undefined;
  const { tip, expiryHeight, expiryValid, relayStale } = sellerHeight(accounts, info.latestBlock ?? 0, expiry);
  const amountValid = !!units && !!token && units <= BigInt(token.amount);
  const valid = walletChainName === ChainNameEnum.catecashDevnetChainName &&
    !!selected && !!token && (!!preview || (!relayStale && !needsRefresh)) &&
    amountValid && catemoto(price.trim()) &&
    catemoto(anchor.trim()) && BigInt(anchor.trim()) >= MIN_ANCHOR_CATEMOTO &&
    expiryValid && !readOnly && !busy && !txid && !uncertain && !monitor.loading && !monitor.storageError;

  useEffect(() => {
    if (preview && !sending && tip >= preview.expiryHeight) {
      setSaved(undefined);
      setFailure({ code: 'intent_expired' });
    }
  }, [preview, sending, tip]);

  const refreshBalances = async () => {
    setFailure(undefined);
    setReviewIssue(undefined);
    if (!selected || !selectedTicker || !token) {
      setReload(count => count + 1);
      setNeedsRefresh(false);
      return;
    }
    const request = generation.current;
    setPreparing(true);
    try {
      const refreshed = await cate20Accounts(walletChainName, owners);
      if (request !== generation.current) return;
      setSnapshot({ walletId, chain: walletChainName, owners: ownersKey, state: 'ready', accounts: refreshed });
      setNeedsRefresh(false);
      checkSelection(refreshed, selected.address, selectedTicker, token.decimals, units ?? 0n);
    } catch {
      if (request === generation.current) {
        setNeedsRefresh(true);
        setReviewIssue('balances-unavailable');
      }
    } finally {
      if (request === generation.current) setPreparing(false);
    }
  };

  const checkSelection = (rows: Cate20Account[], seller: string, symbol: string, decimals: number, quantity: bigint) => {
    const checked = checkSellerBalance(rows, seller, symbol, decimals, quantity);
    if (checked.ok) return checked.balance;
    if (checked.issue === 'address-unavailable' || checked.issue === 'token-unavailable') {
      setSource(undefined);
      if (!sellerOptions(rows, symbol, undefined).tickers.includes(symbol)) setTicker(undefined);
    }
    if (checked.issue === 'decimals-changed') {
      setAmount('');
      setAmountTouched(false);
    }
    setReviewIssue(checked.issue);
    return undefined;
  };

  const review = async (previous?: Cate20DexIntentPreview) => {
    if (!valid || !selected || !selectedTicker || !token || !units) return;
    const seller = selected.address;
    const request = generation.current;
    setFailure(undefined);
    setPreparing(true);
    setReviewIssue(undefined);
    try {
      const refreshed = await cate20Accounts(walletChainName, ownersKey ? ownersKey.split('\n') : []);
      if (generation.current !== request) return;
      setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
        state: 'ready', accounts: refreshed });
      const balance = checkSelection(refreshed, seller, selectedTicker, token.decimals, units);
      if (!balance) return;
      const height = sellerHeight(refreshed, Math.max(tip, latestTip.current ?? 0), expiry);
      if (height.relayStale) {
        setReviewIssue('relay-stale');
      } else if (height.expiryValid) {
        const { parsedExpiry } = height;
        setExpiry(String(parsedExpiry));
        const outcome = await previewCate20DexIntent({
          chain: walletChainName, source: seller, ticker: selectedTicker, amount: String(units),
          reviewTip: height.tip, tokenDecimals: balance.decimals,
          priceCatemoto: price.trim(), expiryHeight: parsedExpiry, anchorCatemoto: anchor.trim(),
        }).catch(() => undefined);
        if (generation.current !== request) return;
        if (!outcome) {
          setReviewIssue('signing-failed');
        } else if (outcome.kind === 'error') {
          setFailure({ errorKey: outcome.errorKey });
        } else if (outcome.receipt.kind === 'error') {
          const { code } = outcome.receipt;
          if (['token_unavailable', 'decimals_changed', 'insufficient_token_balance', 'relay_stale',
            'intent_expired', 'invalid_seller'].includes(code)) setNeedsRefresh(true);
          if (code === 'token_unavailable' || code === 'invalid_seller') {
            setSource(undefined);
            setReviewIssue(code === 'token_unavailable' ? 'token-unavailable' : 'address-unavailable');
          } else if (code === 'decimals_changed') {
            setAmount('');
            setAmountTouched(false);
            setReviewIssue('decimals-changed');
          } else if (code === 'insufficient_token_balance') setReviewIssue('insufficient-balance');
          else if (code === 'read_only') setReviewIssue('read-only');
          else if (code === 'signing_failed') setReviewIssue('signing-failed');
          else if (code === 'stale_wallet_data') setReviewIssue('stale-wallet-data');
          else if (code === 'invalid_terms') setFailure({ errorKey: 'cate20-dex.invalid-terms' });
          else if (code === 'insufficient_funds') setFailure({ errorKey: 'cate20-dex.insufficient-funds' });
          else setFailure({ code: code === 'invalid_preview' ? 'invalid_response' : code });
        } else {
          const next = outcome.receipt.preview;
          if (previous && previous.rawHex === next.rawHex) {
            setReviewIssue('stale-wallet-data');
            return;
          }
          setSaved({ preview: next, decimals: balance.decimals, walletKey,
            changes: previous && changedFields(previous, next) });
        }
      }
    } catch {
      if (generation.current === request)
        setSnapshot({ walletId, chain: walletChainName, owners: ownersKey,
          state: 'error', accounts: [] });
    } finally {
      if (generation.current === request) setPreparing(false);
    }
  };

  const submit = async () => {
    if (!valid || !preview || submitting.current || tip >= preview.expiryHeight) return;
    const request = generation.current;
    submitting.current = true;
    setSending(true);
    setFailure(undefined);
    try {
      const sent = await createCate20DexIntent({
        chain: walletChainName,
        source: preview.seller,
        ticker: preview.ticker,
        amount: preview.amount,
        priceCatemoto: preview.priceCatemoto,
        expiryHeight: preview.expiryHeight,
        anchorCatemoto: preview.anchorCatemoto,
      }, preview);
      if (generation.current !== request) return;
      setSaved(undefined);
      if (sent.kind === 'error') {
        setFailure({ errorKey: sent.errorKey });
      } else if (sent.receipt.kind === 'refresh' || (sent.receipt.kind === 'error' &&
          ['stale_nonce', 'seller_funding_invalid', 'intent_fee_invalid'].includes(sent.receipt.code))) {
        await review(preview);
      } else if (sent.receipt.kind === 'error') {
        setFailure({ code: sent.receipt.code });
        if (sent.receipt.code === 'broadcast_unknown') setUncertain(true);
        if (sent.receipt.code === 'broadcast_unknown' || sent.receipt.code === 'active_intent') monitor.reload();
      } else {
        monitor.track({ seller: preview.seller, ticker: preview.ticker, amount: preview.amount,
          nonce: preview.nonce, priceCatemoto: preview.priceCatemoto, expiryHeight: preview.expiryHeight,
          anchorCatemoto: preview.anchorCatemoto, txid: sent.receipt.txid, uncertain: false,
          tokenDecimals: sale?.decimals });
      }
    } catch {
      if (generation.current !== request) return;
      setSaved(undefined);
      setUncertain(true);
      monitor.reload();
      setFailure({ code: 'broadcast_unknown' });
    } finally {
      submitting.current = false;
      setSending(false);
    }
  };

  return <View style={{ gap: space16 }}>
    <Button variant="text" title={t(preview ? 'edit' : 'back')}
      onPress={preview ? () => setSaved(undefined) : onClose}
      disabled={busy} testID={preview ? 'cate20.dex.sell.edit' : 'cate20.dex.sell.back'} />
    <Text variant="subtitle">{preview ? t('review-title') : t('title')}</Text>
    {reviewIssue && <Text variant="bodySmall" tone="warning" testID="cate20.dex.sell.review-error">
      {t(reviewIssue)}</Text>}
    {monitor.loading ? <Text variant="bodySmall">{t('loading')}</Text> :
      monitor.storageError ? <>
        <Text variant="bodySmall" tone="warning">{t('storage-error')}</Text>
        <Button variant="text" title={t('retry')} onPress={monitor.reload} />
      </> : intent ? <>
      <Text variant="body">{t(intent.offerId || intent.listed ? 'offer-id' :
        intent.uncertain && (!status || status.kind === 'pending' || status.kind === 'error') ?
          'uncertain' : 'submitted')}</Text>
      <Text variant="address" testID="cate20.dex.sell.id" selectable>{intent.offerId ?? intent.txid}</Text>
      <Text variant="bodyStrong" testID="cate20.dex.sell.quantity">{intent.tokenDecimals === undefined ?
        `${intent.amount} ${intent.ticker} (${t('base-units')})` :
        `${formatExactAmount(formatTokenAmount(intent.amount, intent.tokenDecimals))} ${intent.ticker}`}</Text>
      <Text variant="bodySmall">{t('sale-price')}: {cate(intent.priceCatemoto)}</Text>
      <Text variant="bodySmall">{t('expiry')}: {intent.expiryHeight}</Text>
      <Text variant="bodySmall" testID="cate20.dex.sell.status">
        {t(sellerStatus(intent, status, !!listingFailure))}
      </Text>
      {status && 'confirmations' in status &&
        <Text variant="bodySmall">{t('confirmations')}: {status.confirmations}</Text>}
      {status && 'fillTxid' in status && <>
        <Text variant="bodySmall">{t('fill-id')}</Text>
        <Text variant="address" selectable>{status.fillTxid}</Text>
      </>}
      {status?.kind === 'error' && <TradeError failure={{ code: status.code }} />}
      {!closed && (intent.publicationPending || status?.kind === 'error') &&
        <Button variant="text" title={t(intent.publicationPending ? 'recheck' : 'retry')}
          onPress={monitor.refresh} disabled={busy} testID="cate20.dex.sell.retry" />}
      {closed ?
        <Button variant="text" title={t('dismiss')} disabled={status?.kind === 'expired' && info.latestBlock <= intent.expiryHeight} onPress={() => {
          monitor.clear().then(() => { setUncertain(false); setFailure(undefined); setReload(n => n + 1); })
            .catch(() => setFailure({ code: 'dex_unavailable' }));
        }} testID="cate20.dex.sell.dismiss" /> :
        !intent.listed && !intent.publicationPending && <Button variant="primary" title={t('list-offer')}
          onPress={() => { listOffer(); }} busy={busy} disabled={!canList} testID="cate20.dex.sell.list" />}
      {!intent.listed && !intent.publicationPending && !closed && <>
        {readOnly && <Text variant="bodySmall" tone="warning">{t('read-only')}</Text>}
        {!owners.includes(intent.seller) && <Text variant="bodySmall" tone="warning">{t('address-unavailable')}</Text>}
        {listingFailure && status?.kind !== 'error' && <>
          <TradeError failure={listingFailure} />
          <Button variant="text" title={t('retry')} testID="cate20.dex.sell.recheck"
            onPress={() => { setFailure(undefined); monitor.refresh(); }} />
        </>}
      </>}
    </> : !current ? <Text variant="bodySmall" testID="cate20.dex.sell.loading">{t('loading')}</Text> :
      current.state === 'error' ? <Text variant="bodySmall" tone="warning"
        testID="cate20.dex.sell.error">{t('balances-unavailable')}</Text> :
      tickers.length === 0 ? <Text variant="bodySmall" testID="cate20.dex.sell.empty">
        {t('no-tokens')}</Text> : sale && preview ? <>
      {sale.changes && <Text variant="bodyStrong" tone="warning" testID="cate20.dex.sell.changed">
        {[t('review-updated'), sale.changes.map(t).join(', ')].join(' ')}
      </Text>}
      <Text variant="bodyStrong" testID="cate20.dex.sell.summary">
        {formatExactAmount(formatTokenAmount(preview.amount, sale.decimals))} {preview.ticker}
      </Text>
      <View style={{ gap: space8 }}>
        <Text variant="bodySmall" tone="muted">{t('seller')}</Text>
        <Text variant="address" selectable>{preview.seller}</Text>
        <Text variant="bodySmall">{t('sale-price')}: {cate(preview.priceCatemoto)}</Text>
        <Text variant="bodySmall">{t('nonce')}: {preview.nonce}</Text>
        <Text variant="bodySmall">{t('expiry')}: {preview.expiryHeight}</Text>
      </View>
      <View style={{ gap: space8 }}>
        <Text variant="bodySmall">{t('fee')}: {cate(preview.feeCatemoto)}</Text>
        <Text variant="bodySmall">{t('anchor-value')}: {cate(preview.anchorCatemoto)}</Text>
        <Text variant="bodySmall">{t('anchor-index')}: {preview.anchorVout}</Text>
        <Text variant="bodyStrong">{t('required')}: {cate(preview.requiredCatemoto)}</Text>
      </View>
      <View style={{ gap: space8 }}>
        <Text variant="bodySmall" tone="muted">{t('funding-txid')}</Text>
        <Text variant="address" selectable>{preview.fundingTxid}</Text>
        <Text variant="bodySmall">{t('funding-index')}: {preview.fundingVout}</Text>
        <Text variant="bodySmall">{t('funding-value')}: {cate(preview.fundingCatemoto)}</Text>
        <Text variant="bodySmall">{t('change')}: {cate(preview.changeCatemoto)}</Text>
      </View>
      <Button variant="primary" title={t('submit')} onPress={() => { submit(); }}
        disabled={!valid || tip >= preview.expiryHeight} busy={busy} testID="cate20.dex.sell.submit" />
    </> : <>
      <Text variant="bodySmall" tone="muted">{t('devnet-only')}</Text>
      <Text variant="bodySmall" tone="muted">{t('token')}</Text>
      <View style={{ gap: space8 }}>
        {tickers.map(entry => <Button disabled={busy} key={entry} variant={entry === selectedTicker ? 'primary' : 'secondary'}
          title={entry} onPress={() => { setTicker(entry); setSource(''); setReviewIssue(undefined); }}
          testID={`cate20.dex.sell.token.${entry}`} />)}
      </View>
      <Text variant="bodySmall" tone="muted">{t('seller')}</Text>
      <View style={{ gap: space8 }}>
        {sources.map(account => {
          const balance = account.tokens.find(entry => entry.ticker === selectedTicker)!;
          const display = `${formatTokenAmount(balance.amount, balance.decimals)} ${selectedTicker}`;
          return <Button disabled={busy} key={account.address}
            variant={account.address === selected?.address ? 'primary' : 'secondary'}
            title={`${account.address.slice(0, 10)}…${account.address.slice(-8)} · ${display}`}
            accessibilityLabel={`${account.address}, ${display}`}
            onPress={() => { setSource(account.address); setReviewIssue(undefined); }}
            testID={`cate20.dex.sell.address.${account.address}`} />;
        })}
      </View>
      <TextField disabled={busy} label={t('amount')} value={amount} onChangeText={text => { setAmount(text); setAmountTouched(true); setReviewIssue(undefined); }}
        keyboardType="decimal-pad" helper={token ? `${t('available')}: ${formatTokenAmount(token.amount, token.decimals)}` : undefined}
        error={amountTouched && token && !amountValid && !reviewIssue ?
          t(units ? 'insufficient-balance' : 'amount-invalid') : undefined}
        testID="cate20.dex.sell.amount" />
      <TextField disabled={busy} label={t('price')} value={price} onChangeText={text => { setPrice(text); setPriceTouched(true); }}
        keyboardType="number-pad" helper={t('price-help')}
        error={priceTouched && !catemoto(price.trim()) ? t('price-invalid') : undefined}
        testID="cate20.dex.sell.price" />
      <TextField disabled={busy} label={t('expiry')} value={expiryHeight} onChangeText={setExpiry}
        keyboardType="number-pad" helper={t('expiry-help')}
        error={!expiryValid ? t('expiry-invalid') : undefined}
        testID="cate20.dex.sell.expiry" />
      <TextField disabled={busy} label={t('anchor')} value={anchor} onChangeText={setAnchor}
        keyboardType="number-pad" helper={t('anchor-help')}
        error={!catemoto(anchor.trim()) || BigInt(anchor.trim()) < MIN_ANCHOR_CATEMOTO
          ? t('anchor-invalid') : undefined}
        testID="cate20.dex.sell.anchor" />
      {relayStale && reviewIssue !== 'relay-stale' &&
        <Text variant="bodySmall" tone="warning">{t('relay-stale')}</Text>}
      {readOnly && <Text variant="bodySmall" tone="warning">{t('read-only')}</Text>}

      {failure && <TradeError failure={failure} />}
      <Button variant="primary" title={t('review')} onPress={() => { review(); }}
        disabled={!valid} busy={busy} testID="cate20.dex.sell.review" />
    </>}
    {!preview && !txid && (needsRefresh || relayStale || current?.state === 'error' || reviewIssue === 'relay-stale') &&
      <Button variant="text" title={t('refresh')} disabled={busy} testID="cate20.dex.sell.refresh"
        onPress={() => { refreshBalances(); }} />}
  </View>;
}
