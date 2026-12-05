import React, { useContext } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ChainNameEnum, Route } from '@app/AppState';
import { ContextAppLoaded, useSwapService } from '@app/context';
import { HomeTabNavigation } from '@app/types';
import { iconSize, space8, space16, space20, useTheme } from '@app/theme';
import { formatAtomicAmount } from '@app/utils/formatAmount';
import Utils from '@app/utils';
import ListRow from '@ui/primitives/ListRow';
import Text from '@ui/primitives/Text';
import { ChainLogo } from '@ui/widgets/ChainSelect';
import Card from '@ui/widgets/Card';
import {
  ReceiveTabIcon,
  SendTabIcon,
  SwapTabIcon,
} from '@ui/primitives/Icons/TabIcons';
import SolanaHomeBalances from '@screens/CateTrade/SolanaHomeBalances';
import Cate20Balances from './Cate20Balances';

export default function HomeAssets() {
  const navigation = useNavigation<HomeTabNavigation<'History'>>();
  const { height } = useWindowDimensions();
  const { colors } = useTheme();
  const {
    info,
    privacy,
    readOnly,
    server,
    totalBalance,
    translate,
    walletChainName,
  } = useContext(ContextAppLoaded);
  const swapService = useSwapService();
  const mainnetCatecash =
    walletChainName === ChainNameEnum.catecashMainnetChainName;
  const devnetCatecash =
    walletChainName === ChainNameEnum.catecashDevnetChainName;
  const catecash =
    mainnetCatecash ||
    devnetCatecash ||
    walletChainName === ChainNameEnum.catecashTestnetChainName;
  const canSpend = !readOnly && server.kind === 'remote';
  const canSwap = canSpend && (mainnetCatecash || !!swapService);
  const zec = totalBalance
    ? totalBalance.totalIronwoodBalance +
      totalBalance.totalOrchardBalance +
      totalBalance.totalSaplingBalance +
      totalBalance.totalTransparentBalance
    : 0;
  const amount = totalBalance?.catecashAtomic
    ? formatAtomicAmount(totalBalance.catecashAtomic.total)
    : Utils.splitZecAmountIntoBigSmall(zec).bigPart;
  const network = walletChainName
    ? `${catecash ? 'Catecash' : 'Zcash'} ${translate(`settings.value-chainname-${walletChainName}`) as string}`
    : '';

  return (
    <View style={styles.assets}>
      <View style={styles.actions}>
        {canSpend && (
          <View style={styles.action}>
            <Card
              onPress={() =>
                navigation.navigate(Route.Send, {
                  asset: undefined,
                  ticker: undefined,
                })
              }
              testID="home.send"
            >
              <View style={styles.actionContent}>
                <SendTabIcon
                  size={iconSize}
                  color={colors.fgAccent}
                  leaf={colors.fgAccent}
                />
                <Text variant="bodySmall">
                  {translate('loadedapp.tab-send') as string}
                </Text>
              </View>
            </Card>
          </View>
        )}
        {canSwap && (
          <View style={styles.action}>
            <Card
              onPress={() => navigation.navigate(Route.Swap)}
              testID="home.swap"
            >
              <View style={styles.actionContent}>
                <SwapTabIcon
                  size={iconSize}
                  color={colors.fgAccent}
                  leaf={colors.fgAccent}
                />
                <Text variant="bodySmall">
                  {translate('loadedapp.tab-swap') as string}
                </Text>
              </View>
            </Card>
          </View>
        )}
        <View style={styles.action}>
          <Card
            onPress={() => navigation.navigate(Route.Receive)}
            testID="home.receive"
          >
            <View style={styles.actionContent}>
              <ReceiveTabIcon
                size={iconSize}
                color={colors.fgAccent}
                leaf={colors.fgAccent}
              />
              <Text variant="bodySmall">
                {translate('loadedapp.tab-receive') as string}
              </Text>
            </View>
          </Card>
        </View>
      </View>
      <View style={[styles.heading, { borderColor: colors.borderSubtle }]}>
        <Text variant="bodyStrong">
          {translate('loadedapp.home-assets') as string}
        </Text>
      </View>
      <ScrollView
        style={{ maxHeight: Math.max(height * 0.28, 140) }}
        nestedScrollEnabled
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.assetCard}>
          <Card flush>
            <ListRow
              title={info.currencyName}
              subtitle={network || undefined}
              leading={
                <ChainLogo chain={catecash ? 'CATE' : 'ZEC'} size={36} />
              }
              trailing={
                <Text variant="bodyStrong">{privacy ? '••••' : amount}</Text>
              }
              onPress={
                canSpend
                  ? () =>
                      navigation.navigate(
                        Route.Send,
                        catecash ? { asset: 'CATE' } : undefined,
                      )
                  : undefined
              }
              testID="home.asset.native"
            />
          </Card>
        </View>
        {mainnetCatecash && (
          <SolanaHomeBalances
            onSelect={
              canSpend
                ? asset => navigation.navigate(Route.Send, { asset })
                : undefined
            }
          />
        )}
        {devnetCatecash && (
          <Cate20Balances
            onSelect={
              canSpend
                ? ticker =>
                    navigation.navigate(Route.Send, { asset: 'Tokens', ticker })
                : undefined
            }
          />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  assets: { paddingBottom: space8 },
  actions: {
    flexDirection: 'row',
    gap: space8,
    marginHorizontal: space20,
    marginBottom: space16,
  },
  action: { flex: 1 },
  actionContent: { alignItems: 'center', gap: space8 },
  assetCard: { marginHorizontal: space20, marginBottom: space8 },
  heading: { marginHorizontal: space20, paddingTop: space8, borderTopWidth: 1 },
});
