import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import Button from '@ui/primitives/Button';
import Text from '@ui/primitives/Text';
import TextField from '@ui/primitives/TextField';
import { space16, space20 } from '@app/theme';
import { useSolanaAccount } from '@app/walletBackend/useSolanaAccount';
import { sendSolana, type SolanaAsset } from '@app/walletBackend/solanaWallet';

type Props = { asset: SolanaAsset };

export default function SolanaTransfer({ asset }: Props) {
  const {
    enabled,
    address,
    balances,
    error: balanceError,
    refresh,
  } = useSolanaAccount();
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const submit = async () => {
    setBusy(true);
    setMessage('');
    try {
      const signature = await sendSolana(
        'mainnet',
        asset,
        recipient.trim(),
        amount.trim(),
        address,
      );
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

  const confirm = () =>
    Alert.alert(
      `Send ${asset}`,
      `${amount} ${asset}\nTo: ${recipient.trim()}\nA Solana network fee applies.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send',
          onPress: () => {
            submit();
          },
        },
      ],
    );

  const balance =
    balances && (asset === 'SOL' ? balances.sol : balances.catecoin);
  const decimals = asset === 'SOL' ? 9 : 6;
  const available =
    balance === null || balance === undefined
      ? undefined
      : `${Number(balance) / 10 ** decimals} ${asset}`;

  return (
    <View style={{ gap: space20 }}>
      <TextField
        label="To"
        placeholder="Solana address"
        value={recipient}
        onChangeText={setRecipient}
        mono
        autoCapitalize="none"
        autoCorrect={false}
        testID="send.solana.recipient"
      />
      <TextField
        label="Amount"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        helper={available ? `Available ${available}` : undefined}
        testID="send.solana.amount"
      />
      {!enabled && (
        <Text variant="bodySmall" tone="warning">
          Enable Solana in Settings to send {asset}.
        </Text>
      )}
      {!!balanceError && (
        <Text variant="bodySmall" tone="warning">
          {balanceError}
        </Text>
      )}
      {!!message && (
        <Text variant="bodySmall" tone="warning">
          {message}
        </Text>
      )}
      <View style={{ marginTop: space16, marginBottom: space20 }}>
        <Button
          variant="primary"
          title={`Review ${asset} send`}
          onPress={confirm}
          disabled={
            !enabled || busy || !recipient.trim() || !amount.trim() || !address
          }
          busy={busy}
          testID="send.solana.review"
        />
      </View>
    </View>
  );
}
