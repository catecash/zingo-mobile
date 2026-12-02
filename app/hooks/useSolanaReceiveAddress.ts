import { useCallback, useContext, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { solanaEnabled } from '@app/walletBackend/solanaPreference';

export function useSolanaReceiveAddress() {
  const { walletChainName, walletId, readOnly } = useContext(ContextAppLoaded);
  const [enabled, setEnabled] = useState(false);
  const [address, setAddress] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    setEnabled(false);
    setAddress('');
    const load = async () => {
      if (walletChainName !== ChainNameEnum.catecashMainnetChainName || readOnly ||
          !(await solanaEnabled(walletId))) return;
      const wallet = await import('@app/walletBackend/solanaWallet');
      const owner = await wallet.solanaReceiveAddress();
      if (active) { setAddress(owner); setEnabled(true); }
    };
    load().catch(() => { if (active) { setAddress(''); setEnabled(false); } });
    return () => { active = false; };
  }, [walletChainName, walletId, readOnly]));

  return { enabled, address };
}
