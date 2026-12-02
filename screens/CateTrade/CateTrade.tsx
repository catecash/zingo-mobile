import React, { useCallback, useContext, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { ChainNameEnum, Route } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import type { WalletNavigation } from '@app/types';
import { space8, space16, space20, useTheme } from '@app/theme';
import Header from '@ui/widgets/Header';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';
import {
  makeOffer, prepareTake,
  type CateSwap,
} from '@app/walletBackend/catecashSwap';
import { parseOfferAmount } from '@app/walletBackend/swapAmount';
import { solanaEnabled } from '@app/walletBackend/solanaPreference';
import { dismissOnDrag } from '@ui/primitives/keyboardDismiss';
import { formatUnits } from './swapText';

const CateTrade = () => {
  const { translate, walletChainName, walletId, readOnly, seedBackedUp } = useContext(ContextAppLoaded);
  const navigation = useNavigation<WalletNavigation>();
  const { colors } = useTheme();
  const t = (key: string) => translate(`cate-trade.${key}`) as string;
  const mainnetWallet = walletChainName === ChainNameEnum.catecashMainnetChainName;
  const [enabled, setEnabled] = useState(false);
  const [solanaReady, setSolanaReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [direction, setDirection] = useState<'take' | 'make'>('make');
  const [offerAmount, setOfferAmount] = useState('100');
  const [offerAddress, setOfferAddress] = useState('');
  const offerAtoms = parseOfferAmount(offerAmount);

  useFocusEffect(useCallback(() => {
    let active = true;
    setSolanaReady(false);
    if (mainnetWallet && !readOnly) {
      solanaEnabled(walletId).then(async saved => {
        if (!active) return;
        if (!saved) {
          setEnabled(false);
          setSolanaReady(true);
          return;
        }
        setEnabled(true);
        setSolanaReady(true);
      }).catch(error => { if (active) {
        setEnabled(false);
        setSolanaReady(true);
        setMessage(String(error));
      } });
    } else {
      setEnabled(false);
      setSolanaReady(true);
    }
    return () => { active = false; };
  }, [mainnetWallet, readOnly, walletId]));

  const runSwap = async (action: () => Promise<string | CateSwap>) => {
    setBusy(true);
    setMessage('');
    try {
      if (!mainnetWallet || !enabled || readOnly || !seedBackedUp) {
        throw new Error('Open a backed-up Catecash Mainnet wallet and enable Solana.');
      }
      const progress = await action();
      if (typeof progress === 'string') {
        setMessage(progress);
      } else {
        navigation.navigate(Route.CateSwapDetail, { orderAddress: progress.orderAddress });
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setMessage(detail);
      Alert.alert(detail.startsWith('Not enough SOL.') ? 'Not enough SOL' : 'Swap needs attention', detail);
    }
    finally { setBusy(false); }
  };

  const confirmSwap = (title: string, detail: string, action: () => Promise<string | CateSwap>) => {
    Alert.alert(title, detail, [
      { text: t('cancel'), style: 'cancel' },
      { text: 'Continue', onPress: () => { runSwap(action); } },
    ]);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <Header title={t('title')} noBalance noPriceRow />
      <KeyboardAwareScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        bottomOffset={space20}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={dismissOnDrag}
        showsVerticalScrollIndicator={false}
      >
        <Card>
          <Text variant="screenTitle">Catecoin ↔ CATE</Text>
          <Text variant="bodySmall" tone="muted">100 Catecoin = 1 CATE</Text>
        </Card>
        {!solanaReady && <Card><Text variant="bodySmall" tone="muted">Loading Solana account…</Text></Card>}
        {solanaReady && !enabled && !readOnly && (
          <Card>
            <Text variant="subtitle">Solana is off</Text>
            <Text variant="bodySmall" tone="muted">Enable the Solana account in Settings to make or take an offer.</Text>
            <Button variant="primary" title="Open Settings" onPress={() => navigation.navigate(Route.Settings)} />
          </Card>
        )}
        {solanaReady && enabled && (
          <Card>
            <Card>
              <Text variant="caption" tone="muted">You give</Text>
              <Text variant="subtitle">{direction === 'make' ? 'Catecoin' : 'CATE'}</Text>
              {direction === 'make' ? (
                <TextField label="" accessibilityLabel="Catecoin amount" value={offerAmount}
                  onChangeText={setOfferAmount} keyboardType="decimal-pad" />
              ) : <Text variant="bodySmall" tone="muted">Amount set by the offer</Text>}
            </Card>
            <Button variant="secondary" title="⇅" accessibilityLabel="Flip swap direction"
              testID="cate-swap.flip" style={styles.flip}
              onPress={() => { setDirection(direction === 'make' ? 'take' : 'make'); setMessage(''); }} />
            <Card>
              <Text variant="caption" tone="muted">You receive</Text>
              <Text variant="subtitle">{direction === 'make' ? 'CATE' : 'Catecoin'}</Text>
              <Text variant="screenTitle">{direction === 'make' && offerAtoms !== undefined
                ? formatUnits(offerAtoms, 8) : '—'}</Text>
            </Card>
            {direction === 'take' ? (
              <>
                <Text variant="bodySmall" tone="muted">Enter a funded offer address to review the amount before locking CATE.</Text>
                <TextField label="Offer address" value={offerAddress} onChangeText={setOfferAddress}
                  mono autoCapitalize="none" autoCorrect={false} />
                <Button variant="primary" title="Review offer" disabled={busy || !offerAddress.trim()}
                  onPress={() => { runSwap(() => prepareTake(walletId, offerAddress.trim())); }} />
              </>
            ) : (
              <>
                <Text variant="bodySmall" tone="muted">1–20,000,000 Catecoin. Another wallet must take your offer.</Text>
                <Button variant="primary" title="Make offer" disabled={busy || offerAtoms === undefined}
                  onPress={() => {
                    if (offerAtoms === undefined) return;
                    confirmSwap('Offer Catecoin on Mainnet',
                      `${formatUnits(offerAtoms, 6)} Catecoin will enter the swap program for ${formatUnits(offerAtoms, 8)} CATE. Keep this wallet available until the offer settles or you recover it.`,
                      () => makeOffer(walletId, offerAtoms));
                  }} />
              </>
            )}
          </Card>
        )}
        {readOnly && <Text variant="bodySmall" tone="muted">{t('view-only')}</Text>}
        {!!message && <Text variant="bodySmall" tone="warning">{message}</Text>}
        <Text variant="bodySmall" tone="muted">{t('swap-status')}</Text>
      </KeyboardAwareScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: space20, paddingTop: space20, paddingBottom: 120, gap: space16 },
  flip: { alignSelf: 'center', width: 56, marginVertical: -space8 },
});

export default CateTrade;
