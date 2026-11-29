import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { ContextAppLoaded } from '@app/context';
import { space8, space16, space20, useTheme } from '@app/theme';
import { useSolanaAccount } from '@app/walletBackend/useSolanaAccount';
import Text from '@ui/primitives/Text';
import { formatUnits } from './swapText';

export default function SolanaHomeBalances() {
  const { privacy } = useContext(ContextAppLoaded);
  const { enabled, balances } = useSolanaAccount();
  const { colors } = useTheme();
  if (!enabled) return null;
  return (
    <View style={[styles.row, { borderColor: colors.borderSubtle }]}>
      <View style={styles.asset}>
        <Text variant="caption" tone="muted">SOL</Text>
        <Text variant="bodyStrong">{privacy ? '••••' : balances ? formatUnits(balances.sol, 9) : '—'}</Text>
      </View>
      <View style={styles.asset}>
        <Text variant="caption" tone="muted">Catecoin</Text>
        <Text variant="bodyStrong">{privacy ? '••••' : balances ? formatUnits(balances.catecoin, 6) : '—'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space16, marginHorizontal: space20,
    marginBottom: space8, paddingVertical: space8, borderTopWidth: 1 },
  asset: { flex: 1, gap: space8 },
});
