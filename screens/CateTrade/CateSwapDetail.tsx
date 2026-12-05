import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Route } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import type { AppDrawerParamList } from '@app/types';
import { space16, space20, useTheme } from '@app/theme';
import { cancelOffer, continueSwap, savedSwaps, swapAtoms, type CateSwap } from '@app/walletBackend/catecashSwap';
import { readSwapOrder, type SwapOrder } from '@app/walletBackend/solanaSwap';
import Header from '@ui/widgets/Header';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import { formatUnits, swapPair } from './swapText';

type Props = NativeStackScreenProps<AppDrawerParamList, typeof Route.CateSwapDetail>;

function statusText(record: CateSwap, status: number | undefined): string {
  if (status === undefined) return record.role === 'maker'
    ? 'Saved locally. No onchain offer or Catecoin lock was found.'
    : 'The onchain offer was not found.';
  if (status === 0) return record.role === 'maker'
    ? 'Open. Share the offer address with another wallet.'
    : 'Open. Check and continue to accept the offer and lock CATE.';
  if (status === 1) return record.role === 'maker'
    ? 'Accepted. Wait for the CATE lock to confirm, then check and continue.'
    : 'Accepted. Check and continue as the CATE lock confirms and the maker settles.';
  if (status === 2) return 'Completed. The Catecoin was delivered.';
  if (status === 3) return 'Cancelled. The Catecoin was returned.';
  return record.role === 'maker'
    ? 'Refunded. The Catecoin was returned.'
    : 'Catecoin refunded. Check and continue when the CATE refund height is reached.';
}

const CateSwapDetail: React.FunctionComponent<Props> = ({ navigation, route }) => {
  const { walletId, readOnly } = useContext(ContextAppLoaded);
  const { colors } = useTheme();
  const { orderAddress } = route.params;
  const [record, setRecord] = useState<CateSwap>();
  const [order, setOrder] = useState<SwapOrder>();
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoaded(false);
    const saved = (await savedSwaps(walletId)).find(swap => swap.orderAddress === orderAddress);
    if (!saved) throw new Error('This offer is missing from the wallet recovery records.');
    setRecord(saved);
    const live = await readSwapOrder(orderAddress);
    if (live && (live.id !== saved.orderId || live.secretHash !== saved.secretHash ||
        live.makerCateClaimKey !== saved.makerCateClaimKey ||
        live.cateAtoms !== swapAtoms(saved) || live.tokenAtoms !== swapAtoms(saved))) {
      throw new Error('The onchain offer differs from the saved recovery record.');
    }
    setOrder(live);
    setLoaded(true);
  }, [walletId, orderAddress]);

  useEffect(() => {
    refresh().catch(error => setMessage(String(error)));
  }, [refresh]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage('');
    try {
      const progress = await action();
      setMessage(progress);
      await refresh().catch(error => setMessage(`${progress}\nStatus refresh failed: ${String(error)}`));
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  };

  const confirmContinue = () => {
    if (!record) return;
    const detail = record.role === 'maker'
      ? 'This may post the offer, collect CATE after its lock confirms, or refund Catecoin after its deadline.'
      : `This may accept the offer, lock ${formatUnits(swapAtoms(record), 8)} CATE, collect Catecoin, or send the saved CATE refund.`;
    Alert.alert('Check and continue', detail, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', onPress: () => { run(() => continueSwap(record)); } },
    ]);
  };

  const confirmCancel = () => {
    if (!record || record.role !== 'maker') return;
    Alert.alert('Cancel open offer',
      `Return ${formatUnits(swapAtoms(record), 6)} Catecoin to your Solana account.`, [
        { text: 'Keep offer', style: 'cancel' },
        { text: 'Return Catecoin', onPress: () => { run(() => cancelOffer(record)); } },
      ]);
  };

  const canContinue = loaded && record && !readOnly &&
    (record.role === 'maker' ? (order === undefined
      ? record.expiry > Date.now() / 1000 + 2 * 60 * 60 : order.status < 2) :
      order !== undefined && [0, 1, 4].includes(order.status));

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <Header title="Swap details" closeScreen={() => navigation.goBack()} noBalance noPriceRow />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {record ? (
          <>
            <Card>
              <Text variant="screenTitle">{swapPair(record)}</Text>
              <Text variant="bodySmall" tone="muted">{record.role === 'maker' ? 'Your offer' : 'Offer you accepted'}</Text>
              <Text variant="bodyStrong">{loaded ? statusText(record, order?.status) :
                message ? 'Offer status unavailable.' : 'Checking offer status…'}</Text>
              {loaded && record.role === 'maker' && !order &&
                <Text variant="bodySmall" tone="muted">This saved recovery record is not proof that funds were locked. The offer cannot be taken until it appears onchain.</Text>}
            </Card>
            <Card>
              <Text variant="subtitle">Offer address</Text>
              <Text variant="address">{record.orderAddress}</Text>
              <Button variant="secondary" title="Copy offer address" onPress={() => {
                Clipboard.setString(record.orderAddress); setMessage('Offer address copied.');
              }} />
              {order && <Text variant="bodySmall" tone="muted">Acceptance deadline: {new Date(order.expiry * 1000).toLocaleString()}</Text>}
              {record.role === 'taker' && <Text variant="bodySmall" tone="muted">CATE refund height: {record.refundHeight}</Text>}
            </Card>
            <Card>
              <Text variant="subtitle">Manage swap</Text>
              <Button variant="secondary" title="Refresh status" disabled={busy}
                onPress={() => { refresh().then(() => setMessage('Status refreshed.')).catch(error => setMessage(String(error))); }} />
              {canContinue && <Button variant="primary" title="Check and continue" disabled={busy} busy={busy}
                onPress={confirmContinue} />}
              {record.role === 'maker' && loaded && order?.status === 0 &&
                <Button variant="secondary" title="Cancel open offer" disabled={busy} onPress={confirmCancel} />}
              <Text variant="bodySmall" tone="muted">Keep this wallet and its recovery record until the swap completes or refunds.</Text>
            </Card>
          </>
        ) : <Card><Text variant="bodySmall" tone="muted">Loading saved offer…</Text></Card>}
        {!!message && <Text variant="bodySmall" tone="warning">{message}</Text>}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: space20, paddingTop: space20, paddingBottom: 80, gap: space16 },
});

export default CateSwapDetail;
