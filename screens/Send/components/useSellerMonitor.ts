import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ChainNameEnum } from '@app/AppState';
import { cate20DexNetwork } from '@app/services/cate20';
import { checkSellerReadiness, type SellerReadiness } from '@app/services/cate20SellerReadiness';
import { clearSellerIntent, loadSellerIntent, reconcileSellerOffer, type SellerIntent } from '@app/services/cate20SellerStore';

const POLL_MS = 10_000;

type Snapshot = {
  scope: string;
  sale?: SellerIntent;
  storageError: boolean;
};

function terminal(status: SellerReadiness) {
  if (status.kind === 'expired' || status.kind === 'filled' || status.kind === 'failed') return true;
  return status.kind === 'error' && [
    'intent_transaction_mismatch', 'seller_funding_invalid', 'wrong_network', 'request_rejected',
  ].includes(status.code);
}

export function useSellerMonitor(walletId: string, chain: ChainNameEnum, tip: number) {
  const scope = JSON.stringify([chain, walletId]);
  const enabled = !!cate20DexNetwork(chain) && !!walletId;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [status, setStatus] = useState<SellerReadiness>();
  const [reloadId, setReloadId] = useState(0);
  const [checkId, setCheckId] = useState(0);
  const [active, setActive] = useState(() => !['inactive', 'background', 'unknown', 'extension'].includes(AppState.currentState));
  const generation = useRef(0);
  const current = snapshot?.scope === scope ? snapshot : undefined;
  const sale = current?.sale;
  const session = useRef(scope);
  const flight = useRef<{ scope: string; txid: string; done: Promise<void> } | undefined>(undefined);
  const stopped = useRef<{ sale: SellerIntent; status: SellerReadiness } | undefined>(undefined);

  useLayoutEffect(() => {
    session.current = scope;
    stopped.current = undefined;
    const request = ++generation.current;
    setSnapshot(undefined);
    if (enabled) {
      loadSellerIntent(chain, walletId).then(intent => {
        if (generation.current === request) setSnapshot({ scope, sale: intent, storageError: false });
      }).catch(() => {
        if (generation.current === request) setSnapshot({ scope, storageError: true });
      });
    }
    return () => {
      session.current = '';
      generation.current += 1;
    };
  }, [chain, walletId, scope, enabled, reloadId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  useLayoutEffect(() => {
    setStatus(undefined);
    if (!sale || !active || !enabled) return;
    if (stopped.current?.sale === sale) {
      setStatus(stopped.current.status);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (signal.aborted) return;
      let next: SellerReadiness;
      try {
        if (sale.publicationPending) {
          const restored = await reconcileSellerOffer(chain, walletId, sale, signal);
          if (signal.aborted) return;
          if (!restored.publicationPending) {
            setSnapshot({ scope, sale: restored, storageError: false });
            return;
          }
        }
        next = await checkSellerReadiness(chain, sale, tip, signal);
      } catch {
        next = { kind: 'error', code: 'dex_unavailable' };
      }
      if (signal.aborted) return;
      setStatus(next);
      if (terminal(next)) stopped.current = { sale, status: next };
      else timer = setTimeout(start, POLL_MS);
    };
    const start = () => {
      if (signal.aborted) return;
      const prior = flight.current;
      const done = prior?.scope === scope && prior.txid === sale.txid ? prior.done.then(check) : check();
      flight.current = { scope, txid: sale.txid, done };
    };
    start();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, chain, enabled, sale, tip, checkId, scope, walletId]);

  function track(intent: SellerIntent) {
    if (session.current !== scope || !enabled) return;
    stopped.current = undefined;
    generation.current += 1;
    setSnapshot({ scope, sale: intent, storageError: false });
  }

  async function clear() {
    if (!sale || session.current !== scope) return;
    const request = ++generation.current;
    try {
      await clearSellerIntent(chain, walletId, sale);
      if (generation.current === request) setSnapshot({ scope, storageError: false });
    } catch (error) {
      if (generation.current === request) setSnapshot({ scope, sale, storageError: true });
      throw error;
    }
  }

  return {
    loading: enabled && !current,
    storageError: current?.storageError ?? false,
    sale,
    status: sale && active ? status : undefined,
    track,
    clear,
    reload: () => setReloadId(id => id + 1),
    refresh: () => {
      stopped.current = undefined;
      setCheckId(id => id + 1);
    },
  };
}
