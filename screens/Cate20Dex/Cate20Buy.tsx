import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { AddressKindEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { cate20DexNetwork } from '@app/services/cate20';
import { cate20DexOfferSummaries, type Cate20DexIntentOfferSummary } from '@app/services/cate20Dex';
import type { Cate20DexFillPreview } from '@app/walletBackend';
import { buyerSyncReady } from '@app/walletBackend/utils/syncProgress';
import { formatAtomicAmount } from '@app/utils/formatAmount';
import { space16, space20 } from '@app/theme';
import { useBuyerMonitor } from '@screens/Send/components/useBuyerMonitor';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TradeError, { type DexTradeFailure } from './TradeError';

const styles = StyleSheet.create({ fill: { flex: 1 } });
const cate = (atomic: string) => `${formatAtomicAmount(atomic, 8)} CATE`;

export default function Cate20Buy() {
  const { walletId, walletChainName, addresses, readOnly } = useContext(ContextAppLoaded);
  const owners = addresses?.filter(a => a.addressKind === AddressKindEnum.t).map(a => a.address) ?? [];
  return <BuyerSession key={JSON.stringify([walletId, walletChainName, owners, readOnly])} owners={owners} />;
}

function BuyerSession({ owners }: { owners: string[] }) {
  const tabHeight = useBottomTabBarHeight();
  const { bottom } = useSafeAreaInsets();
  const clearance = Math.max(tabHeight, bottom);
  const { walletId, info, syncingStatus, switching, previewCate20DexFill, completeCate20DexFill, readOnly, translate,
    walletChainName: chain } = useContext(ContextAppLoaded);
  const t = (key: string) => translate(`cate20-dex-buy.${key}`) as string;
  const [offers, setOffers] = useState<Cate20DexIntentOfferSummary[]>([]);
  const [selected, setSelected] = useState<Cate20DexIntentOfferSummary>();
  const [source, setSource] = useState(owners[0]);
  const [preview, setPreview] = useState<Cate20DexFillPreview>();
  const [failure, setFailure] = useState<DexTradeFailure>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const tip = info.latestBlock;
  const synced = switching?.kind !== 'opening' && buyerSyncReady(syncingStatus, tip);
  const syncGeneration = useRef(0);
  const monitor = useBuyerMonitor(walletId, chain, tip);
  const { fill, status } = monitor;
  const tradeNetwork = !!cate20DexNetwork(chain);
  const refresh = useCallback(async () => {
    if (!tradeNetwork || lock.current) return;
    const request = ++generation.current;
    setBusy(true);
    setFailure(undefined);
    setNotice('');
    try {
      const result = await cate20DexOfferSummaries(chain);
      if (generation.current !== request) return;
      if (result.kind === 'error') { setOffers([]); setFailure({ errorKey: result.errorKey }); }
      else setOffers(result.data.filter(offer => offer.status === 'open'));
    } catch { if (generation.current === request) setFailure({ code: 'dex_unavailable' }); }
    finally { if (generation.current === request) setBusy(false); }
  }, [chain, tradeNetwork]);

  useFocusEffect(useCallback(() => {
    refresh();
    return () => { generation.current += 1; setPreview(undefined); };
  }, [refresh]));

  const expired = !!selected && tip >= selected.intent.expiryHeight;
  useEffect(() => {
    if (expired || !synced) {
      syncGeneration.current += 1;
      setPreview(undefined);
    }
  }, [expired, synced, preview]);
  const blocked = !walletId || !source || !synced || expired || readOnly || busy || !!fill ||
    monitor.loading || monitor.storageError;
  const purchase = async () => {
    if (blocked || !selected || lock.current) return;
    lock.current = true;
    const session = syncGeneration.current;
    const request = ++generation.current;
    setBusy(true);
    setNotice('');
    setFailure(undefined);
    try {
      const args = { chain, source, id: selected.id };
      const result = preview ? await completeCate20DexFill(args, preview) : await previewCate20DexFill(args);
      if (preview) setPreview(undefined);
      if (generation.current !== request) { monitor.reload(); return; }
      if (result.kind === 'error') { setFailure({ errorKey: result.errorKey }); return; }
      const receipt = result.receipt;
      if (receipt.kind === 'error') {
        const { code } = receipt;
        if (code === 'DexStaleChain') setNotice('wallet-sync');
        else if (code === 'fill_changed') setNotice('stale-review');
        else if (code === 'active_fill' || code === 'broadcast_unknown') {
          setNotice(code === 'active_fill' ? 'active-fill' : 'uncertain');
          monitor.reload();
        } else setFailure({ code });
      } else if (receipt.kind === 'fillPreview') {
        const p = receipt.data;
        const { intent } = selected;
        if (session !== syncGeneration.current || p.id !== selected.id || p.source !== source || p.seller !== selected.seller ||
            p.ticker !== intent.ticker || p.amount !== intent.amount || p.priceCatemoto !== intent.priceCatemoto ||
            p.expiryHeight !== intent.expiryHeight || p.nonce !== intent.nonce) {
          setNotice('stale-review');
        } else setPreview(p);
      } else {
        setSelected(undefined);
        monitor.reload();
      }
    } catch {
      setPreview(undefined);
      setFailure({ code: 'dex_unavailable' });
      if (preview) monitor.reload();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const terms = fill ?? preview ?? selected?.intent;
  const terminal = status?.kind === 'complete' || status?.kind === 'failed';
  const state = status?.kind === 'failed' ? status.code.replace('_', '-') :
    status?.kind === 'error' ? 'stale' : fill?.uncertain && (!status || status.kind === 'broadcast') ?
      'uncertain' : status?.kind.replace('_', '-') ?? 'checking';
  const confirming = !!preview && !expired && !fill && !monitor.loading && !monitor.storageError;
  return <View testID="cate20.dex.buy.viewport" style={[styles.fill, { paddingBottom: clearance }]}>
    <ScrollView testID="cate20.dex.buy.scroll" style={styles.fill}
      contentContainerStyle={{ padding: space20, gap: space16 }}>
      <Text variant="subtitle">{t('title')}</Text>
      {!tradeNetwork ? <Text variant="bodySmall">{t('devnet-only')}</Text> :
        monitor.loading ? <Text variant="bodySmall">{t('checking')}</Text> :
        monitor.storageError ? <>
          <TradeError failure={{ code: 'dex_unavailable' }} />
          <Button variant="secondary" title={t('retry')} onPress={monitor.reload} />
        </> : terms ? <>
          {!fill && <Button variant="text" title={t('back')} disabled={busy} onPress={() => {
            setSelected(undefined); setPreview(undefined); refresh();
          }} testID="cate20.dex.buy.back" />}
          <Text variant="bodyStrong">{terms.amount} {terms.ticker} {t('base-units')}</Text>
          <Text variant="bodySmall">{t('price')}: {cate(terms.priceCatemoto)}</Text>
          <Text variant="bodySmall">{t('expiry')}: {terms.expiryHeight}</Text>
          <Text variant="bodySmall">{t('seller')}</Text>
          <Text variant="address" selectable>{fill?.seller ?? preview?.seller ?? selected?.seller}</Text>
          <Text variant="bodySmall">{t('offer-id')}</Text>
          <Text variant="address" selectable>{fill?.id ?? selected?.id}</Text>
          {fill ? <>
            <Text variant="bodySmall" testID="cate20.dex.buy.status">{t(state)}</Text>
            <Text variant="address" selectable>{fill.txid}</Text>
            {status?.kind === 'error' && <TradeError failure={{ code: status.code === 'wrong_network' ?
              'DexInvalidTerms' : status.code }} />}
            {terminal ? <Button variant="secondary" title={t('new-purchase')} onPress={() => {
              monitor.clear().then(() => { setSelected(undefined); setPreview(undefined); refresh(); })
                .catch(() => setFailure({ code: 'Save' }));
            }} testID="cate20.dex.buy.clear" /> :
              <Button variant="text" title={t('retry')} onPress={monitor.refresh} testID="cate20.dex.buy.retry" />}
          </> : <>
            <Text variant="bodySmall">{t('funding')}</Text>
            {owners.map(address => <Button key={address} disabled={busy}
              variant={address === source ? 'primary' : 'secondary'}
              title={`${address.slice(0, 10)}…${address.slice(-8)}`}
              onPress={() => { setSource(address); setPreview(undefined); setFailure(undefined); setNotice(''); }}
              testID={`cate20.dex.buy.funding.${address}`} />)}
            {preview && !expired ? <>
              <Text variant="address" selectable>{preview.source}</Text>
              <Text variant="bodySmall" testID="cate20.dex.buy.fee">{t('fee')}: {cate(preview.feeCatemoto)}</Text>
              <Text variant="bodyStrong" testID="cate20.dex.buy.total">{t('total')}: {cate(preview.requiredCatemoto)}</Text>
              <Text variant="bodySmall">{t('input')}</Text>
              <Text variant="address" selectable>{preview.fundingTxid}:{preview.fundingVout}</Text>
              <Text variant="bodySmall">{t('funding-amount')}: {cate(preview.fundingCatemoto)}</Text>
              <Text variant="bodySmall">{t('change')}: {cate(preview.changeCatemoto)}</Text>
            </> : <Text variant="bodySmall" tone="muted">{t(expired ? 'expired' : !synced ? 'wallet-sync' : 'funding-check')}</Text>}
            {notice && synced && <Text variant="bodySmall" tone="warning">{t(notice)}</Text>}
            {!confirming && <Button variant="primary" title={t('preview')} onPress={() => { purchase(); }}
              disabled={blocked} busy={busy} testID="cate20.dex.buy.preview" />}
          </>}
        </> : <>
          <Button variant="text" title={t('refresh')} onPress={() => { refresh(); }}
            disabled={busy} busy={busy} testID="cate20.dex.buy.refresh" />
          {offers.length === 0 && <Text variant="bodySmall">{busy ? t('loading') : t('empty')}</Text>}
          {offers.map(offer => <View key={offer.id} style={{ gap: space16 }}>
            <Text variant="bodyStrong">{offer.intent.amount} {offer.intent.ticker} {t('base-units')}</Text>
            <Text variant="bodySmall">{cate(offer.intent.priceCatemoto)}</Text>
            <Button variant="secondary" title={t('review')} onPress={() => { setSelected(offer); setFailure(undefined); }}
              disabled={busy} testID={`cate20.dex.buy.offer.${offer.id}`} />
          </View>)}
        </>}
      {failure && <TradeError failure={failure} />}
    </ScrollView>
    {confirming && <View testID="cate20.dex.buy.actions" style={{ paddingHorizontal: space20, paddingBottom: space20 }}>
      <Button variant="primary" title={t('confirm')} onPress={() => { purchase(); }}
        disabled={blocked} busy={busy} testID="cate20.dex.buy.confirm" />
    </View>}
  </View>;
}
