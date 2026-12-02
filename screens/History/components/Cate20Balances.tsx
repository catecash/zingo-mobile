import React, { useCallback, useContext, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AddressKindEnum, ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { space8, space16, space20, useTheme } from '@app/theme';
import Text from '@ui/primitives/Text';
import { cate20Balances, formatTokenAmount } from '@app/services/cate20';

type Token = { ticker: string; amount: string; decimals: number };
type ViewState =
  | { kind: 'loading' }
  | { kind: 'ready'; tokens: Token[]; height: number; tip: number }
  | { kind: 'error' };

export default function Cate20Balances() {
  const { addresses, privacy, server } = useContext(ContextAppLoaded);
  const { colors } = useTheme();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const owners = useMemo(() => addresses?.filter(address => address.addressKind === AddressKindEnum.t)
    .map(address => address.address) ?? [], [addresses]);

  useFocusEffect(useCallback(() => {
    if (server.chainName !== ChainNameEnum.catecashDevnetChainName || owners.length === 0) return;
    let active = true;
    setState({ kind: 'loading' });
    cate20Balances(owners).then(balance => {
      if (active) setState({ kind: 'ready', ...balance });
    }).catch(() => { if (active) setState({ kind: 'error' }); });
    return () => { active = false; };
  }, [server.chainName, owners]));

  if (server.chainName !== ChainNameEnum.catecashDevnetChainName) return null;
  return (
    <View style={[styles.card, { borderColor: colors.borderSubtle }]}>
      <Text variant="caption" tone="muted">Devnet tokens</Text>
      {owners.length === 0 ? <Text variant="body">Create a transparent receive address to see tokens.</Text>
        : state.kind === 'loading' ? <Text variant="body">Loading tokens…</Text>
        : state.kind === 'error' ? <Text variant="body">Token balances are unavailable.</Text>
        : state.tokens.length === 0 ? <Text variant="body">No tokens at these addresses.</Text>
        : state.tokens.map(token => (
          <View key={token.ticker} style={styles.row}>
            <Text variant="bodyStrong">{token.ticker.toUpperCase()}</Text>
            <Text variant="bodyStrong">{privacy ? '••••' : formatTokenAmount(token.amount, token.decimals)}</Text>
          </View>
        ))}
      {state.kind === 'ready' && state.height < state.tip &&
        <Text variant="caption" tone="muted">Token index syncing at block {state.height}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space20, marginBottom: space8, paddingVertical: space8,
    borderTopWidth: 1, gap: space8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space16 },
});
