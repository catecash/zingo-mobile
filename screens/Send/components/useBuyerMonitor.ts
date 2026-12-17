import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ChainNameEnum } from '@app/AppState';
import { cate20DexNetwork } from '@app/services/cate20';
import { checkBuyerStatus, type BuyerStatus } from '@app/services/cate20BuyerStatus';
import { clearBuyerFill, loadBuyerFill, type BuyerFill } from '@app/services/cate20BuyerStore';

type Snapshot = { scope: string; fill?: BuyerFill; storageError: boolean };
const POLL_MS = 10_000;

export function useBuyerMonitor(walletId: string, chain: ChainNameEnum, tip: number) {
  const scope = JSON.stringify([chain, walletId]);
  const enabled = !!walletId && !!cate20DexNetwork(chain);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [status, setStatus] = useState<BuyerStatus>();
  const [reloadId, setReloadId] = useState(0);
  const [checkId, setCheckId] = useState(0);
  const [active, setActive] = useState(() => !['inactive', 'background', 'unknown', 'extension'].includes(AppState.currentState));
  const current = snapshot?.scope === scope ? snapshot : undefined;
  const fill = current?.fill;
  const generation = useRef(0);
  const session = useRef(scope);
  const flight = useRef<{ scope: string; txid: string; done: Promise<void> } | undefined>(undefined);

  useLayoutEffect(() => {
    session.current = scope;
    const request = ++generation.current;
    setSnapshot(undefined);
    if (enabled) {
      loadBuyerFill(chain, walletId).then(saved => {
        if (request === generation.current) setSnapshot({ scope, fill: saved, storageError: false });
      }).catch(() => {
        if (request === generation.current) setSnapshot({ scope, storageError: true });
      });
    }
    return () => {
      session.current = '';
      generation.current += 1;
    };
  }, [scope, enabled, chain, walletId, reloadId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  useLayoutEffect(() => {
    setStatus(undefined);
    if (!enabled || !active || !fill) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (signal.aborted) return;
      let next: BuyerStatus;
      try {
        next = await checkBuyerStatus(chain, fill, tip, signal);
      } catch {
        next = { kind: 'error', code: 'dex_unavailable' };
      }
      if (signal.aborted) return;
      setStatus(next);
      if (next.kind !== 'complete' && next.kind !== 'failed') timer = setTimeout(start, POLL_MS);
    };
    const start = () => {
      if (signal.aborted) return;
      const prior = flight.current;
      const done = prior?.scope === scope && prior.txid === fill.txid ? prior.done.then(check) : check();
      flight.current = { scope, txid: fill.txid, done };
    };
    start();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, active, chain, scope, fill, tip, checkId]);

  function track(saved: BuyerFill) {
    if (!enabled || session.current !== scope) return;
    generation.current += 1;
    setSnapshot({ scope, fill: saved, storageError: false });
  }

  async function clear() {
    if (!fill || session.current !== scope || (status?.kind !== 'complete' && status?.kind !== 'failed')) return;
    const request = ++generation.current;
    try {
      await clearBuyerFill(chain, walletId, fill);
      if (generation.current === request) setSnapshot({ scope, storageError: false });
    } catch (error) {
      if (generation.current === request) setSnapshot({ scope, fill, storageError: true });
      throw error;
    }
  }

  return {
    loading: enabled && !current,
    storageError: current?.storageError ?? false,
    fill,
    status: fill && active ? status : undefined,
    track,
    clear,
    reload: () => setReloadId(id => id + 1),
    refresh: () => setCheckId(id => id + 1),
  };
}
