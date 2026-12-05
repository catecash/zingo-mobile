import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { ContextAppLoaded } from '@app/context';
import { space8, space20 } from '@app/theme';
import { useSolanaAccount } from '@app/walletBackend/useSolanaAccount';
import Text from '@ui/primitives/Text';
import ListRow from '@ui/primitives/ListRow';
import { ChainLogo } from '@ui/widgets/ChainSelect';
import Card from '@ui/widgets/Card';
import { formatUnits } from './swapText';

export default function SolanaHomeBalances({
  onSelect,
  filter = '',
}: {
  onSelect?: (asset: 'SOL' | 'Catecoin') => void;
  filter?: string;
}) {
  const { privacy, translate } = useContext(ContextAppLoaded);
  const { enabled, balances } = useSolanaAccount();
  if (!enabled) return null;
  const query = filter.trim().toLowerCase();
  return (
    <View>
      {'sol solana mainnet'.includes(query) && (
        <View style={styles.card}>
          <Card flush>
            <ListRow
              title="SOL"
              subtitle={translate('cate-trade.mainnet') as string}
              leading={<ChainLogo chain="SOL" size={36} />}
              testID="home.asset.sol"
              onPress={onSelect ? () => onSelect('SOL') : undefined}
              trailing={
                <Text variant="bodyStrong">
                  {privacy
                    ? '••••'
                    : balances
                      ? formatUnits(balances.sol, 9)
                      : '—'}
                </Text>
              }
            />
          </Card>
        </View>
      )}
      {'catecoin solana mainnet'.includes(query) && (
        <View style={styles.card}>
          <Card flush>
            <ListRow
              title="Catecoin"
              subtitle={translate('cate-trade.mainnet') as string}
              leading={<ChainLogo chain="Catecoin" size={36} />}
              testID="home.asset.catecoin"
              onPress={onSelect ? () => onSelect('Catecoin') : undefined}
              trailing={
                <Text variant="bodyStrong">
                  {privacy
                    ? '••••'
                    : balances
                      ? formatUnits(balances.catecoin, 6)
                      : '—'}
                </Text>
              }
            />
          </Card>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space20, marginBottom: space8 },
});
