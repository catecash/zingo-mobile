import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Clipboard from '@react-native-clipboard/clipboard';
import { radiusMd, space8, space12, space16, useTheme } from '@app/theme';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import { CopyIcon } from '@ui/primitives/Icons/CopyIcon';
import { ContextAppLoaded } from '@app/context';
import { SnackbarDurationEnum } from '@app/AppState';

export default function SolanaAddressCard({ address }: { address: string }) {
  const { colors } = useTheme();
  const { addLastSnackbar, translate } = useContext(ContextAppLoaded);
  const copy = () => {
    Clipboard.setString(address);
    const copied = translate('history.addresscopied');
    if (typeof copied === 'string') addLastSnackbar(copied, SnackbarDurationEnum.short);
  };
  return (
    <View style={styles.content} testID="receive.solana-card">
      <Card>
        <View style={styles.center}>
          <Text variant="bodyStrong">Solana Mainnet</Text>
          <Text variant="bodySmall" tone="muted">Receive SOL or Catecoin at this address.</Text>
          <View style={[styles.qr, { backgroundColor: colors.bgQrPaper }]}>
            <QRCode value={address} size={200} ecl="L"
              color={colors.fgQrInk} backgroundColor={colors.bgQrPaper} />
          </View>
          <Text variant="address" style={styles.address}>{address}</Text>
        </View>
      </Card>
      <Button variant="secondary" icon={CopyIcon} title="Copy Solana address"
        testID="receive.solana-copy" onPress={copy} />
      <Text variant="bodySmall" tone="muted" style={styles.note}>
        Use this address only on Solana Mainnet.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: space16 },
  center: { alignItems: 'center', gap: space12 },
  qr: { padding: space12, borderRadius: radiusMd },
  address: { textAlign: 'center', marginTop: space8 },
  note: { textAlign: 'center' },
});
