import React, { useContext, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Clipboard from '@react-native-clipboard/clipboard';
import { ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { space8, space12, space16, space20, useTheme } from '@app/theme';
import {
  sendSolana,
  solanaBalances,
  solanaReceiveAddress,
  type SolanaAsset,
  type SolanaCluster,
} from '@app/walletBackend/solanaWallet';
import Header from '@ui/widgets/Header';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';

const formatUnits = (raw: bigint, decimals: number) => {
  const scale = 10n ** BigInt(decimals);
  const fraction = String(raw % scale).padStart(decimals, '0').replace(/0+$/, '');
  return `${raw / scale}${fraction ? '.' + fraction : ''}`;
};

const CateTrade = () => {
  const { translate, walletChainName, walletId, readOnly, seedBackedUp } = useContext(ContextAppLoaded);
  const { colors } = useTheme();
  const t = (key: string) => translate(`cate-trade.${key}`) as string;
  const cluster: SolanaCluster = walletChainName === ChainNameEnum.catecashDevnetChainName ? 'devnet' : 'mainnet';
  const storageKey = `catecash.solana.enabled.${walletId}`;
  const [enabled, setEnabled] = useState(false);
  const [owner, setOwner] = useState('');
  const [sol, setSol] = useState('—');
  const [catecoin, setCatecoin] = useState('—');
  const [asset, setAsset] = useState<SolanaAsset>('SOL');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    setEnabled(false);
    setOwner('');
    if (!readOnly) {
      AsyncStorage.getItem(storageKey).then(async saved => {
        if (saved !== '1') return;
        const address = await solanaReceiveAddress();
        if (!active) return;
        setOwner(address);
        setEnabled(true);
        const balances = await solanaBalances(cluster);
        if (!active) return;
        setSol(formatUnits(balances.sol, 9));
        setCatecoin(formatUnits(balances.catecoin, 6));
      }).catch(error => { if (active) setMessage(String(error)); });
    }
    return () => { active = false; };
  }, [storageKey, cluster, readOnly]);

  const refresh = async () => {
    const balances = await solanaBalances(cluster);
    setSol(formatUnits(balances.sol, 9));
    setCatecoin(formatUnits(balances.catecoin, 6));
  };

  const toggle = async (next: boolean) => {
    setBusy(true);
    setMessage('');
    try {
      if (next) {
        if (!seedBackedUp) throw new Error(t('backup-first'));
        const address = await solanaReceiveAddress();
        await AsyncStorage.setItem(storageKey, '1');
        setOwner(address);
        setEnabled(true);
        await refresh();
      } else {
        await AsyncStorage.setItem(storageKey, '0');
        setEnabled(false);
        setOwner('');
        setSol('—');
        setCatecoin('—');
      }
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  };

  const submit = async () => {
    setBusy(true);
    setMessage('');
    try {
      const signature = await sendSolana(cluster, asset, recipient.trim(), amount.trim(), owner);
      setRecipient('');
      setAmount('');
      setMessage(`${t('submitted')}: ${signature}`);
      await refresh();
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  };

  const confirmSend = () => {
    Alert.alert(t('confirm-title'), `${amount} ${asset}\n${recipient.trim()}\n${cluster}\n${t('fee-note')}`, [
      { text: t('cancel'), style: 'cancel' },
      { text: t('send'), onPress: () => { submit(); } },
    ]);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <Header title={t('title')} noBalance noPriceRow />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <Text variant="screenTitle">{t('headline')}</Text>
          <Text variant="bodySmall" tone="muted">{t('description')}</Text>
          <View style={styles.row}>
            <Text variant="bodyStrong">{t('solana-wallet')}</Text>
            <Switch value={enabled} onValueChange={next => { toggle(next); }} disabled={busy || readOnly}
              trackColor={{ false: colors.bgSwitchOff, true: colors.bgAccent }} thumbColor={colors.fgSwitchThumb} />
          </View>
          <Text variant="bodySmall" tone="muted">{t('toggle-note')}</Text>
        </Card>
        {enabled && (
          <>
            <Card>
              <Text variant="subtitle">{cluster === 'devnet' ? t('devnet') : t('mainnet')}</Text>
              <Text variant="bodyStrong">{sol} SOL</Text>
              <Text variant="bodyStrong">{catecoin} {cluster === 'devnet' ? t('mock-catecoin') : 'Catecoin'}</Text>
              <Button variant="secondary" title={t('refresh')} onPress={() => { refresh().catch(error => setMessage(String(error))); }} />
            </Card>
            <Card>
              <Text variant="subtitle">{t('receive')}</Text>
              <Text variant="address">{owner}</Text>
              <Text variant="bodySmall" tone="muted">{t('receive-note')}</Text>
              <Button variant="secondary" title={t('copy')} onPress={() => { Clipboard.setString(owner); setMessage(t('copied')); }} />
            </Card>
            <Card>
              <Text variant="subtitle">{t('send')}</Text>
              <View style={styles.row}>
                <Button variant={asset === 'SOL' ? 'primary' : 'secondary'} title="SOL" onPress={() => setAsset('SOL')} />
                <Button variant={asset === 'Catecoin' ? 'primary' : 'secondary'} title="Catecoin" onPress={() => setAsset('Catecoin')} />
              </View>
              <TextField label={t('recipient')} value={recipient} onChangeText={setRecipient} mono autoCapitalize="none" autoCorrect={false} />
              <TextField label={t('amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
              <Button variant="primary" title={t('review-send')} onPress={confirmSend} disabled={busy || !recipient.trim() || !amount.trim()} busy={busy} />
            </Card>
          </>
        )}
        {readOnly && <Text variant="bodySmall" tone="muted">{t('view-only')}</Text>}
        {!!message && <Text variant="bodySmall" tone="warning">{message}</Text>}
        <Text variant="bodySmall" tone="muted">{t('swap-status')}</Text>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: space20, paddingTop: space20, paddingBottom: 120, gap: space16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space12, marginTop: space8 },
});

export default CateTrade;
