import React, { useCallback, useContext, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Route } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import type { WalletNavigation } from '@app/types';
import { space16, space20, useTheme } from '@app/theme';
import { savedSwaps, type CateSwap } from '@app/walletBackend/catecashSwap';
import Header from '@ui/widgets/Header';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import { swapPair } from './swapText';

const CateSavedSwaps = () => {
  const { walletId } = useContext(ContextAppLoaded);
  const navigation = useNavigation<WalletNavigation>();
  const { colors } = useTheme();
  const [records, setRecords] = useState<CateSwap[]>([]);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setRecords(await savedSwaps(walletId));
    setMessage('');
  }, [walletId]);

  useFocusEffect(useCallback(() => {
    refresh().catch(error => setMessage(String(error)));
  }, [refresh]));

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <Header title="Saved swaps" noBalance noPriceRow />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text variant="screenTitle">Saved swaps</Text>
        <Text variant="bodySmall" tone="muted">Open an offer to view its status and manage the next step.</Text>
        <Button variant="secondary" title="Refresh saved swaps"
          onPress={() => { refresh().catch(error => setMessage(String(error))); }} />
        {records.length === 0 && <Card><Text variant="bodySmall" tone="muted">No saved swaps in this wallet.</Text></Card>}
        {records.map(record => (
          <Card key={record.orderAddress} testID={`saved-swap.${record.orderAddress}`}
            onPress={() => navigation.navigate(Route.CateSwapDetail, { orderAddress: record.orderAddress })}>
            <Text variant="bodyStrong">{swapPair(record)}</Text>
            <Text variant="bodySmall" tone="muted">{record.role === 'maker' ? 'Your offer' : 'Offer you accepted'}</Text>
            <Text variant="address">{`${record.orderAddress.slice(0, 10)}…${record.orderAddress.slice(-10)}`}</Text>
          </Card>
        ))}
        {!!message && <Text variant="bodySmall" tone="warning">{message}</Text>}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: space20, paddingTop: space20, paddingBottom: 120, gap: space16 },
});

export default CateSavedSwaps;
