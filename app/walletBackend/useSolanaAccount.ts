import { useCallback, useContext, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ChainNameEnum } from '@app/AppState';
import { ContextAppLoaded } from '@app/context';
import { solanaEnabled } from './solanaPreference';
import { solanaBalances, solanaReceiveAddress } from './solanaWallet';

type Balances = { sol: bigint; catecoin: bigint };

export function useSolanaAccount() {
  const { walletChainName, walletId, readOnly } = useContext(ContextAppLoaded);
  const [enabled, setEnabled] = useState(false);
  const [address, setAddress] = useState('');
  const [balances, setBalances] = useState<Balances | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const next = await solanaBalances('mainnet');
    setBalances(next);
    setError('');
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    setEnabled(false);
    setAddress('');
    setBalances(null);
    setError('');
    const load = async () => {
      if (walletChainName !== ChainNameEnum.catecashMainnetChainName || readOnly ||
          !(await solanaEnabled(walletId))) {
        if (active) { setEnabled(false); setAddress(''); setBalances(null); }
        return;
      }
      const owner = await solanaReceiveAddress();
      if (!active) return;
      setAddress(owner);
      setEnabled(true);
      try {
        const next = await solanaBalances('mainnet');
        if (active) { setBalances(next); setError(''); }
      } catch (cause) {
        if (active) setError(String(cause));
      }
    };
    load().catch(cause => { if (active) { setEnabled(false); setError(String(cause)); } });
    return () => { active = false; };
  }, [walletChainName, walletId, readOnly]));

  return { enabled, address, balances, error, refresh };
}
