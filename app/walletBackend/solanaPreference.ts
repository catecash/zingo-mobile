import AsyncStorage from '@react-native-async-storage/async-storage';

const key = (walletId: string) => `catecash.solana.enabled.${walletId}`;

export async function solanaEnabled(walletId: string): Promise<boolean> {
  return (await AsyncStorage.getItem(key(walletId))) === '1';
}

export async function setSolanaEnabled(walletId: string, enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(key(walletId), enabled ? '1' : '0');
}
