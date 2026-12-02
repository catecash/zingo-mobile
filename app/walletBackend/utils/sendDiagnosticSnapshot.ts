import RPCModule from '@app/RPCModule';

type NativeReading = {
  status: 'ok' | 'rejected' | 'invalid' | 'timeout';
  value: string;
};

export type SendDiagnosticSnapshot = {
  walletHeight: NativeReading;
  spendableAtomic: NativeReading;
  confirmedIronwoodAtomic: NativeReading;
  confirmedOrchardAtomic: NativeReading;
  confirmedSaplingAtomic: NativeReading;
  syncOutputsPercent: NativeReading;
};

const rejected: NativeReading = { status: 'rejected', value: '' };
const invalid: NativeReading = { status: 'invalid', value: '' };
const timeout: NativeReading = { status: 'timeout', value: '' };
const READ_TIMEOUT_MS = 5000;

function field(
  call: PromiseSettledResult<string>,
  name: string,
): NativeReading {
  if (call.status === 'rejected') return rejected;
  let parsed: unknown;
  try {
    parsed = JSON.parse(call.value);
  } catch {
    return invalid;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return invalid;
  }
  const value: unknown = Reflect.get(parsed, name);
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return { status: 'ok', value: String(value) };
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return { status: 'ok', value };
  }
  return invalid;
}

export async function readSendDiagnosticSnapshot(): Promise<SendDiagnosticSnapshot> {
  const reads = Promise.allSettled([
    RPCModule.getLatestBlockWalletInfo(),
    RPCModule.getSpendableBalanceTotalInfo(),
    RPCModule.getBalanceInfo(),
    RPCModule.statusSyncInfo(),
  ]).then(([height, spendable, balance, sync]) => ({
    walletHeight: field(height, 'height'),
    spendableAtomic: field(spendable, 'spendable_balance'),
    confirmedIronwoodAtomic: field(balance, 'confirmed_ironwood_balance'),
    confirmedOrchardAtomic: field(balance, 'confirmed_orchard_balance'),
    confirmedSaplingAtomic: field(balance, 'confirmed_sapling_balance'),
    syncOutputsPercent: field(sync, 'percentage_total_outputs_scanned'),
  }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<SendDiagnosticSnapshot>(resolve => {
    timer = setTimeout(
      () =>
        resolve({
          walletHeight: timeout,
          spendableAtomic: timeout,
          confirmedIronwoodAtomic: timeout,
          confirmedOrchardAtomic: timeout,
          confirmedSaplingAtomic: timeout,
          syncOutputsPercent: timeout,
        }),
      READ_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([reads, timedOut]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
