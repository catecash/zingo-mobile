import React, { useCallback, useContext, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Route } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import type { WalletNavigation } from '@app/types';
import { space8, space16, space20, useTheme } from '@app/theme';
import {
  savedSwaps,
  swapAtoms,
  type CateSwap,
} from '@app/walletBackend/catecashSwap';
import { readSwapOrders } from '@app/walletBackend/solanaSwap';
import Header from '@ui/widgets/Header';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import { swapPair } from './swapText';

type SwapFilter = 'all' | 'onchain' | 'local';
type SwapSection = 'offers' | 'collected';

function collectedBack(status: number | null | undefined): boolean {
  return status === 3 || status === 4;
}

const CateSavedSwaps = () => {
  const { walletId } = useContext(ContextAppLoaded);
  const navigation = useNavigation<WalletNavigation>();
  const { colors } = useTheme();
  const [records, setRecords] = useState<CateSwap[]>([]);
  const [statuses, setStatuses] = useState<Map<string, number | null>>(
    new Map(),
  );
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<SwapFilter>('all');
  const [section, setSection] = useState<SwapSection>('offers');

  const refresh = useCallback(async () => {
    setRecords([]);
    setStatuses(new Map());
    setMessage('');
    const saved = await savedSwaps(walletId);
    setRecords([...saved].reverse());
    const orders = await readSwapOrders(
      saved.map(record => record.orderAddress),
    );
    const next = new Map<string, number | null>();
    for (const record of saved) {
      const order = orders.get(record.orderAddress);
      if (
        order &&
        (order.id !== record.orderId ||
          order.secretHash !== record.secretHash ||
          order.makerCateClaimKey !== record.makerCateClaimKey ||
          order.cateAtoms !== swapAtoms(record) ||
          order.tokenAtoms !== swapAtoms(record))
      ) {
        throw new Error(
          'An onchain offer differs from its saved recovery record.',
        );
      }
      next.set(record.orderAddress, order?.status ?? null);
    }
    setStatuses(next);
    setMessage('');
  }, [walletId]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(error => setMessage(String(error)));
    }, [refresh]),
  );

  const visible = records.filter(
    record => {
      const status = statuses.get(record.orderAddress);
      if (section === 'collected') return collectedBack(status);
      if (collectedBack(status)) return false;
      return filter === 'all' ||
        (statuses.has(record.orderAddress) &&
          (filter === 'local' ? status === null : status !== null));
    },
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <Header title="Saved swaps" noBalance noPriceRow />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.filters}>
          {(['offers', 'collected'] as const).map(choice => (
            <View key={choice} style={styles.filterSlot}>
              <Button
                size="small"
                variant={section === choice ? 'primary' : 'secondary'}
                title={choice === 'offers' ? 'Offers' : 'Collected back'}
                testID={`saved-swaps.section.${choice}`}
                onPress={() => setSection(choice)}
              />
            </View>
          ))}
        </View>
        <Text variant="bodySmall" tone="muted">
          {section === 'offers'
            ? 'Newest first. Open a swap to manage it.'
            : 'Cancelled and refunded offers. Newest first.'}
        </Text>
        {section === 'offers' && (
          <View style={styles.filters}>
            {(['all', 'onchain', 'local'] as const).map(choice => (
              <View key={choice} style={styles.filterSlot}>
                <Button
                  size="small"
                  variant={filter === choice ? 'primary' : 'secondary'}
                  title={
                    { all: 'All', onchain: 'On Solana', local: 'Local only' }[
                      choice
                    ]
                  }
                  testID={`saved-swaps.filter.${choice}`}
                  onPress={() => setFilter(choice)}
                />
              </View>
            ))}
          </View>
        )}
        <Button
          variant="secondary"
          title="Refresh saved swaps"
          onPress={() => {
            refresh().catch(error => setMessage(String(error)));
          }}
        />
        {records.length === 0 && (
          <Card>
            <Text variant="bodySmall" tone="muted">
              No saved swaps in this wallet.
            </Text>
          </Card>
        )}
        {records.length > 0 && visible.length === 0 && (
          <Card>
            <Text variant="bodySmall" tone="muted">
              {statuses.size < records.length
                ? message
                  ? 'Onchain status is unavailable. Refresh to try again.'
                  : 'Checking onchain status…'
                : section === 'collected'
                  ? 'No cancelled or refunded offers.'
                  : filter === 'onchain'
                    ? 'No swaps found on Solana.'
                    : filter === 'local'
                      ? 'No local-only swaps.'
                      : 'No offers to manage.'}
            </Text>
          </Card>
        )}
        {visible.map(record => (
          <Card
            key={record.orderAddress}
            testID={`saved-swap.${record.orderAddress}`}
            onPress={() =>
              navigation.navigate(Route.CateSwapDetail, {
                orderAddress: record.orderAddress,
              })
            }
          >
            <Text variant="bodyStrong">{swapPair(record)}</Text>
            <Text variant="bodySmall" tone="muted">
              {record.role === 'maker' ? 'Your offer' : 'Offer you accepted'}
            </Text>
            <Text
              variant="bodySmall"
              tone={
                statuses.get(record.orderAddress) === null ? 'warning' : 'muted'
              }
            >
              {statuses.has(record.orderAddress)
                ? statuses.get(record.orderAddress) === null
                  ? record.role === 'maker'
                    ? 'Saved locally · not posted on Solana · no Catecoin locked'
                    : 'Onchain offer missing · check its recovery status'
                  : [
                      'Open on Solana',
                      'Accepted on Solana',
                      'Completed',
                      'Cancelled',
                      'Refunded',
                    ][statuses.get(record.orderAddress) ?? 0]
                : 'Onchain status unavailable'}
            </Text>
            <Text variant="address">{`${record.orderAddress.slice(0, 10)}…${record.orderAddress.slice(-10)}`}</Text>
          </Card>
        ))}
        {!!message && (
          <Text variant="bodySmall" tone="warning">
            {message}
          </Text>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    paddingHorizontal: space20,
    paddingTop: space20,
    paddingBottom: 120,
    gap: space16,
  },
  filters: { flexDirection: 'row', gap: space8 },
  filterSlot: { flex: 1 },
});

export default CateSavedSwaps;
