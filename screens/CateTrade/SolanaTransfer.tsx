import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import Card from '@ui/widgets/Card';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';
import { space8, space16 } from '@app/theme';
import { useSolanaAccount } from '@app/walletBackend/useSolanaAccount';
import { sendSolana, type SolanaAsset } from '@app/walletBackend/solanaWallet';

export default function SolanaTransfer() {
  const { enabled, address, error: balanceError, refresh } = useSolanaAccount();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'send' | 'receive'>('send');
  const [asset, setAsset] = useState<SolanaAsset>('Catecoin');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!enabled) return null;

  const submit = async () => {
    setBusy(true);
    setMessage('');
    try {
      const signature = await sendSolana('mainnet', asset, recipient.trim(), amount.trim(), address);
      setRecipient('');
      setAmount('');
      setMessage(`Sent on Solana: ${signature}`);
      await refresh();
    } catch (cause) {
      setMessage(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => Alert.alert(`Send ${asset} on Solana Mainnet`,
    `${amount} ${asset}\nTo: ${recipient.trim()}\nA network fee applies.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send', onPress: () => { submit(); } },
    ]);

  return (
    <Card>
      <Button variant="secondary" title={open ? 'Solana account ▲' : 'Solana account ▼'}
        onPress={() => setOpen(!open)} />
      {open && (
        <View style={{ gap: space16, paddingTop: space16 }}>
          <View style={styles.row}>
            <View style={styles.half}><Button variant={mode === 'send' ? 'primary' : 'secondary'}
              title="Send" onPress={() => setMode('send')} /></View>
            <View style={styles.half}><Button variant={mode === 'receive' ? 'primary' : 'secondary'}
              title="Receive" onPress={() => setMode('receive')} /></View>
          </View>
          {mode === 'receive' ? (
            <>
              <Text variant="bodySmall" tone="muted">This address receives SOL and Catecoin on Solana Mainnet.</Text>
              <Text variant="address">{address}</Text>
              <Button variant="secondary" title="Copy Solana address" onPress={() => {
                Clipboard.setString(address); setMessage('Solana address copied.');
              }} />
            </>
          ) : (
            <>
              <View style={styles.row}>
                <View style={styles.half}><Button variant={asset === 'SOL' ? 'primary' : 'secondary'}
                  title="SOL" onPress={() => setAsset('SOL')} /></View>
                <View style={styles.half}><Button variant={asset === 'Catecoin' ? 'primary' : 'secondary'}
                  title="Catecoin" onPress={() => setAsset('Catecoin')} /></View>
              </View>
              <TextField label="Solana recipient address" value={recipient} onChangeText={setRecipient}
                mono autoCapitalize="none" autoCorrect={false} />
              <TextField label={`${asset} amount`} value={amount} onChangeText={setAmount}
                keyboardType="decimal-pad" />
              <Button variant="primary" title="Review Solana send" onPress={confirm}
                disabled={busy || !recipient.trim() || !amount.trim() || !address} busy={busy} />
            </>
          )}
          {!!balanceError && <Text variant="bodySmall" tone="warning">{balanceError}</Text>}
          {!!message && <Text variant="bodySmall" tone="warning">{message}</Text>}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space8 },
  half: { flex: 1 },
});
