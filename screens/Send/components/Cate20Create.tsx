import React, { useContext, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { AddressKindEnum } from '@app/AppState';
import { RPCAddressScopeEnum } from '@app/walletBackend/enums/RPCAddressScopeEnum';
import { ContextAppLoaded } from '@app/context';
import { cate20DexPlatform, cate20TickerAvailability, catecashTransparentBalance } from '@app/services/cate20';
import { space8, space16, space20 } from '@app/theme';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';
import Banner from '@ui/widgets/Banner';
import Card from '@ui/widgets/Card';

type Availability = 'unchecked' | 'checking' | 'available' | 'taken' | 'error';

export default function Cate20Create({ onClose }: { onClose: () => void }) {
  const { addresses, readOnly, sendCate20Deploy, translate, walletChainName } =
    useContext(ContextAppLoaded);
  const t = (key: string) => translate(`cate20-create.${key}`) as string;
  const sources = addresses?.filter(address => address.addressKind === AddressKindEnum.t &&
    address.scope === RPCAddressScopeEnum.external)
    .map(address => address.address) ?? [];
  const [source, setSource] = useState(sources[0] ?? '');
  const [ticker, setTicker] = useState('');
  const [availability, setAvailability] = useState<Availability>('unchecked');
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [txid, setTxid] = useState('');
  const [attempted, setAttempted] = useState(false);
  const generation = useRef(0);
  const locked = useRef(false);
  const supported = cate20DexPlatform(walletChainName, Platform.OS);
  const validTicker = /^[A-Z]{1,8}$/.test(ticker);
  useEffect(() => () => { generation.current++; }, []);

  const editTicker = (text: string) => {
    generation.current++;
    setTicker(text.toUpperCase());
    setAvailability('unchecked');
    setReviewing(false);
    setFailure('');
  };
  const chooseSource = (address: string) => {
    if (busy || txid) return;
    generation.current++;
    setSource(address);
    setAvailability('unchecked');
    setReviewing(false);
    setFailure('');
  };
  const checkTicker = async () => {
    if (!supported || readOnly || !source || !validTicker || busy) return;
    const request = ++generation.current;
    setAvailability('checking');
    setFailure('');
    try {
      const available = await cate20TickerAvailability(walletChainName, source, ticker);
      if (request === generation.current) setAvailability(available ? 'available' : 'taken');
    } catch {
      if (request === generation.current) setAvailability('error');
    }
  };
  const submit = async () => {
    if (!supported || readOnly || !source || !validTicker || availability !== 'available' ||
        !reviewing || locked.current || attempted || txid) return;
    const request = ++generation.current;
    locked.current = true;
    setBusy(true);
    setFailure('');
    try {
      const available = await cate20TickerAvailability(walletChainName, source, ticker);
      if (request !== generation.current) return;
      if (!available) {
        setAvailability('taken');
        setReviewing(false);
        return;
      }
      if (await catecashTransparentBalance(walletChainName, source) === 0n) {
        setFailure(t('no-funds'));
        return;
      }
      setAttempted(true);
      const sent = await sendCate20Deploy({ source, ticker });
      if (request !== generation.current) return;
      if (sent.kind === 'error') setFailure(translate(sent.errorKey) as string);
      else setTxid(sent.receipt);
    } catch {
      if (request === generation.current) setFailure(t('submit-error'));
    } finally {
      locked.current = false;
      if (request === generation.current) setBusy(false);
    }
  };

  return <View style={styles.form} testID="cate20.create.screen">
    <Button variant="quiet" title={t('back')} onPress={onClose} disabled={busy}
      testID="cate20.create.back" />
    <Text variant="screenTitle">{t('title')}</Text>
    <Text variant="bodyStrong" tone="accent">
      {translate(`settings.value-chainname-${walletChainName}`) as string}
    </Text>
    <Text variant="bodySmall" tone="muted">{t('intro')}</Text>
    {!supported && <Banner tone="warning" title={t('unavailable-title')}>
      {t('unavailable')}
    </Banner>}
    {supported && <>
      <Text variant="bodySmall" tone="muted">{t('source')}</Text>
      {sources.length === 0 && <Text variant="bodySmall" tone="warning">{t('no-address')}</Text>}
      {sources.map((address, index) => <Card key={address} onPress={() => chooseSource(address)}
        tone={address === source ? 'selected' : 'default'} testID={`cate20.create.source.${index}`}>
        <Text variant="address" tone={address === source ? 'accent' : 'muted'}>{address}</Text>
      </Card>)}
      <TextField label={t('ticker')} value={ticker} onChangeText={editTicker}
        autoCapitalize="characters" autoCorrect={false} maxLength={8}
        placeholder={t('ticker-placeholder')} helper={t('ticker-help')}
        error={ticker.length > 0 && !validTicker ? t('ticker-error') : undefined}
        disabled={busy || !!txid} testID="cate20.create.ticker" />
      <Button variant="secondary" title={t('check')}
        onPress={checkTicker} disabled={!validTicker || !source || readOnly || busy || !!txid}
        busy={availability === 'checking'} testID="cate20.create.check" />
      {availability === 'available' && <Text variant="bodySmall" tone="accent">{t('available')}</Text>}
      {availability === 'taken' && <Text variant="bodySmall" tone="warning">{t('taken')}</Text>}
      {availability === 'error' && <Text variant="bodySmall" tone="warning">{t('check-error')}</Text>}
      {!reviewing && !txid && <Button variant="primary" title={t('review')}
        onPress={() => setReviewing(true)} disabled={availability !== 'available' || readOnly || busy}
        testID="cate20.create.review" />}
      {reviewing && !txid && <Card>
        <View style={styles.review} testID="cate20.create.review-panel">
          <Text variant="subtitle">{t('review-title')}</Text>
          <Text variant="bodyStrong">{ticker}</Text>
          <Text variant="bodySmall" tone="muted">{t('supply')}</Text>
          <Text variant="bodySmall" tone="muted">{t('fee')}</Text>
          <Banner tone="warning" title={t('final-title')}>{t('final')}</Banner>
          <Button variant="primary" title={t('submit')} onPress={submit} busy={busy}
            disabled={busy || attempted} testID="cate20.create.submit" />
          <Button variant="quiet" title={t('edit')} onPress={() => setReviewing(false)}
            disabled={busy} testID="cate20.create.edit" />
        </View>
      </Card>}
      {!!failure && <Text variant="bodySmall" tone="warning" testID="cate20.create.error">{failure}</Text>}
      {attempted && !txid && <Text variant="bodySmall" tone="warning">
        {t('check-history')}
      </Text>}
      {!!txid && <Card>
        <View style={styles.review} testID="cate20.create.submitted">
          <Text variant="subtitle">{t('submitted-title')}</Text>
          <Text variant="bodySmall">{t('submitted')}</Text>
          <Text variant="address" selectable>{txid}</Text>
          <Button variant="secondary" title={t('done')} onPress={onClose} testID="cate20.create.done" />
        </View>
      </Card>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  form: { gap: space16, paddingBottom: space20 },
  review: { gap: space8 },
});
