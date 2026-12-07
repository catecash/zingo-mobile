import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { cate20DexFullSignedOffer, cate20DexOfferSummaries,
  cate20DexPollTradeStatus } from '@app/services/cate20Dex';
import type { Cate20DexIntentOfferSummary, Cate20DexOpenSignedOfferRow,
  Cate20DexTradeStatus } from '@app/services/cate20Dex';
import { space16, space20 } from '@app/theme';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TradeError from './TradeError';
import type { DexTradeFailure } from './TradeError';

export default function Cate20Buy() {
  const { addresses, completeCate20DexFill, readOnly, translate, walletChainName } = useContext(ContextAppLoaded);
  const t = (key: string) => translate(`cate20-dex-buy.${key}`) as string;
  const [offers, setOffers] = useState<Cate20DexIntentOfferSummary[]>([]);
  const [selected, setSelected] = useState<Cate20DexOpenSignedOfferRow>();
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DexTradeFailure>();
  const [submittedId, setSubmittedId] = useState('');
  const [trade, setTrade] = useState<Cate20DexTradeStatus>();
  const owners = useMemo(() => addresses?.filter(address => address.addressKind === AddressKindEnum.t)
    .map(address => address.address) ?? [], [addresses]);
  const chosenSource = owners.includes(source) ? source : owners[0];

  const refresh = useCallback(async () => {
    if (walletChainName !== ChainNameEnum.catecashDevnetChainName) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await cate20DexOfferSummaries(walletChainName);
      if (result.kind === 'error') setFailure({ errorKey: result.errorKey });
      else setOffers(result.data.filter(offer => offer.status === 'open'));
    } catch { setFailure({ code: 'Unknown' }); }
    finally { setBusy(false); }
  }, [walletChainName]);

  useFocusEffect(useCallback(() => { refresh().catch(() => {}); }, [refresh]));

  useEffect(() => {
    if (!submittedId) return;
    const controller = new AbortController();
    cate20DexPollTradeStatus(walletChainName, submittedId, setTrade, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.kind === 'error') setFailure({ errorKey: result.errorKey });
      })
      .catch(() => { if (!controller.signal.aborted) setFailure({ code: 'Unknown' }); });
    return () => controller.abort();
  }, [submittedId, walletChainName]);

  const review = async (id: string) => {
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await cate20DexFullSignedOffer(walletChainName, id);
      if (result.kind === 'error') setFailure({ errorKey: result.errorKey });
      else setSelected(result.data);
    } catch { setFailure({ code: 'Unknown' }); }
    finally { setBusy(false); }
  };

  const fill = async () => {
    if (!selected || !chosenSource || busy || readOnly || submittedId) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await completeCate20DexFill({ chain: walletChainName, source: chosenSource, id: selected.id });
      if (result.kind === 'error') { setFailure({ errorKey: result.errorKey }); return; }
      if (result.receipt.kind === 'error') { setFailure({ code: result.receipt.code }); return; }
      setSubmittedId(selected.id);
      setTrade({ id: selected.id, status: 'broadcast', txid: result.receipt.data.txid,
        confirmations: 0, relayTip: result.receipt.data.relayTip });
    } catch { setFailure({ code: 'Unknown' }); }
    finally { setBusy(false); }
  };

  return <ScrollView contentContainerStyle={{ padding: space20, gap: space16 }}>
    <Text variant="subtitle">{t('title')}</Text>
    {walletChainName !== ChainNameEnum.catecashDevnetChainName ?
      <Text variant="bodySmall">{t('devnet-only')}</Text> : selected ? <>
        <Button variant="text" title={t('back')} disabled={busy || !!submittedId}
          onPress={() => { setSelected(undefined); setTrade(undefined); }} testID="cate20.dex.buy.back" />
        <Text variant="bodyStrong">{selected.intent.amount} {selected.intent.ticker} {t('base-units')}</Text>
        <Text variant="bodySmall">{t('price')}: {selected.intent.priceCatemoto} catemoto</Text>
        <Text variant="bodySmall">{t('fee')}</Text>
        <Text variant="bodySmall">{t('expiry')}: {selected.intent.expiryHeight}</Text>
        <Text variant="bodySmall">{t('seller')}:</Text>
        <Text variant="address" selectable>{selected.seller}</Text>
        <Text variant="bodySmall">{t('offer-id')}:</Text>
        <Text variant="address" selectable>{selected.id}</Text>
        {submittedId ? <>
          <Text variant="bodySmall" testID="cate20.dex.buy.status">{t(
            trade?.status === 'complete' ? 'complete' :
              trade?.status === 'pending_relay' ? 'pending-relay' :
                trade?.status === 'expired' || trade?.status === 'spent' ||
                trade?.status === 'stale' || trade?.status === 'relay_inert'
                  ? trade.status.replace('_', '-') : 'broadcast',
          )}</Text>
          {trade?.txid && <Text variant="address" selectable>{trade.txid}</Text>}
        </> : <>
          <Text variant="bodySmall">{t('funding')}</Text>
          {owners.map(address => <Button key={address}
            variant={address === chosenSource ? 'primary' : 'secondary'}
            title={`${address.slice(0, 10)}…${address.slice(-8)}`}
            onPress={() => setSource(address)} testID={`cate20.dex.buy.funding.${address}`} />)}
          <Text variant="bodySmall" tone="muted">{t('funding-check')}</Text>
          <Button variant="primary" title={t('confirm')} onPress={() => { fill(); }}
            disabled={!chosenSource || readOnly || busy} busy={busy} testID="cate20.dex.buy.confirm" />
        </>}
      </> : <>
        <Button variant="text" title={t('refresh')} onPress={() => { refresh(); }}
          disabled={busy} busy={busy} testID="cate20.dex.buy.refresh" />
        {offers.length === 0 && <Text variant="bodySmall">{busy ? t('loading') : t('empty')}</Text>}
        {offers.map(offer => <View key={offer.id} style={{ gap: space16 }}>
          <Text variant="bodyStrong">{offer.intent.amount} {offer.intent.ticker} {t('base-units')}</Text>
          <Text variant="bodySmall">{offer.intent.priceCatemoto} catemoto</Text>
          <Button variant="secondary" title={t('review')} onPress={() => { review(offer.id); }}
            disabled={busy} testID={`cate20.dex.buy.offer.${offer.id}`} />
        </View>)}
      </>}
    {failure && <TradeError failure={failure} />}
  </ScrollView>;
}
