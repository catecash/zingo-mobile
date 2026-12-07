import React, { useCallback, useContext, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { space8, space20 } from '@app/theme';
import Text from '@ui/primitives/Text';
import ListRow from '@ui/primitives/ListRow';
import Card from '@ui/widgets/Card';
import { cate20Balances, formatTokenAmount } from '@app/services/cate20';

type Token = { ticker: string; amount: string; decimals: number };
type ViewState =
  | { kind: 'loading' }
  | { kind: 'ready'; tokens: Token[]; height: number; tip: number }
  | { kind: 'error' };

export default function Cate20Balances({
  onSelect,
  filter = '',
}: {
  onSelect?: (ticker: string) => void;
  filter?: string;
}) {
  const { addresses, privacy, server, translate } =
    useContext(ContextAppLoaded);
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const owners = useMemo(
    () =>
      addresses
        ?.filter(address => address.addressKind === AddressKindEnum.t)
        .map(address => address.address) ?? [],
    [addresses],
  );

  useFocusEffect(
    useCallback(() => {
      if (
        server.chainName !== ChainNameEnum.catecashDevnetChainName ||
        owners.length === 0
      )
        return;
      let active = true;
      setState({ kind: 'loading' });
      cate20Balances(server.chainName, owners)
        .then(balance => {
          if (active) setState({ kind: 'ready', ...balance });
        })
        .catch(() => {
          if (active) setState({ kind: 'error' });
        });
      return () => {
        active = false;
      };
    }, [server.chainName, owners]),
  );

  if (server.chainName !== ChainNameEnum.catecashDevnetChainName) return null;
  return (
    <View>
      {owners.length === 0 ? (
        <View style={{ marginHorizontal: space20 }}>
          <Text variant="body">
            Create a transparent receive address to see tokens.
          </Text>
        </View>
      ) : state.kind === 'loading' ? (
        <View style={{ marginHorizontal: space20 }}>
          <Text variant="body">Loading tokens…</Text>
        </View>
      ) : state.kind === 'error' ? (
        <View style={{ marginHorizontal: space20 }}>
          <Text variant="body">Token balances are unavailable.</Text>
        </View>
      ) : state.tokens.length === 0 ? (
        <View style={{ marginHorizontal: space20 }}>
          <Text variant="body">No tokens at these addresses.</Text>
        </View>
      ) : (
        state.tokens
          .filter(token =>
            `${token.ticker} Catecash Devnet`
              .toLowerCase()
              .includes(filter.trim().toLowerCase()),
          )
          .map(token => (
            <View key={token.ticker} style={styles.card}>
              <Card flush>
                <ListRow
                  title={token.ticker.toUpperCase()}
                  subtitle={`Catecash ${translate('settings.value-chainname-catecash-devnet') as string}`}
                  onPress={onSelect ? () => onSelect(token.ticker) : undefined}
                  trailing={
                    <Text variant="bodyStrong">
                      {privacy
                        ? '••••'
                        : formatTokenAmount(token.amount, token.decimals)}
                    </Text>
                  }
                  testID={`home.asset.${token.ticker}`}
                />
              </Card>
            </View>
          ))
      )}
      {state.kind === 'ready' && state.height < state.tip && (
        <View style={{ marginHorizontal: space20, marginBottom: space8 }}>
          <Text variant="caption" tone="muted">
            Token index syncing at block {state.height}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space20, marginBottom: space8 },
});
