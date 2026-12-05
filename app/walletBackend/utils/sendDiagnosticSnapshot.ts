import RPCModule from '@app/RPCModule';

type NativeReading = {
  status: 'ok' | 'rejected' | 'invalid' | 'timeout';
  value: string;
};

export type SendDiagnosticSnapshot = {
  nodeProbeOutcome: NativeReading;
  nodeProbeHeight: NativeReading;
  nodeProbeLatencyMs: NativeReading;
  syncCaughtUp: NativeReading;
  performanceLevel: NativeReading;
  walletHeight: NativeReading;
  spendableAtomic: NativeReading;
  confirmedIronwoodAtomic: NativeReading;
  confirmedOrchardAtomic: NativeReading;
  confirmedSaplingAtomic: NativeReading;
  syncOutputsPercent: NativeReading;
  syncBlocksScanned: NativeReading;
  syncSessionBlocksScanned: NativeReading;
  syncBlocksTotal: NativeReading;
  syncRanges: NativeReading;
};

const rejected: NativeReading = { status: 'rejected', value: '' };
const invalid: NativeReading = { status: 'invalid', value: '' };
const timeout: NativeReading = { status: 'timeout', value: '' };
const READ_TIMEOUT_MS = 60000;

function field(response: string, name: string): NativeReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(response);
  } catch {
    return invalid;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return invalid;
  }
  const value: unknown = Reflect.get(parsed, name);
  if (name === 'scan_ranges' && Array.isArray(value)) {
    const parts: string[] = [];
    for (const range of value) {
      if (typeof range !== 'object' || range === null || Array.isArray(range)) return invalid;
      const priority: unknown = Reflect.get(range, 'priority');
      const startRaw: unknown = Reflect.get(range, 'start_block');
      const endRaw: unknown = Reflect.get(range, 'end_block');
      const start = typeof startRaw === 'string' && /^\d+$/.test(startRaw) ? Number(startRaw) : startRaw;
      const end = typeof endRaw === 'string' && /^\d+$/.test(endRaw) ? Number(endRaw) : endRaw;
      if (typeof priority !== 'string' || !/^[A-Za-z]+$/.test(priority) ||
          typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0 ||
          typeof end !== 'number' || !Number.isSafeInteger(end) || end < start) return invalid;
      parts.push(`${priority} ${start}-${end}`);
    }
    return { status: 'ok', value: parts.join('; ') || 'none' };
  }
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return { status: 'ok', value: String(value) };
  }
  if (name === 'performance_level' && typeof value === 'string' &&
      /^(Low|Medium|High|Maximum)$/.test(value)) {
    return { status: 'ok', value };
  }
  if (typeof value === 'boolean') {
    return { status: 'ok', value: String(value) };
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return { status: 'ok', value };
  }
  if (
    name === 'outcome' &&
    typeof value === 'string' &&
    /^(verified|unresolved|unreachable|noAnswer|refused)$/.test(value)
  ) {
    return { status: 'ok', value };
  }
  return invalid;
}

async function read(
  call: Promise<string>,
  name: string,
): Promise<NativeReading> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<NativeReading>(resolve => {
    timer = setTimeout(() => resolve(timeout), READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      call.then(
        response => field(response, name),
        () => rejected,
      ),
      timedOut,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function readSendDiagnosticSnapshot(
  serverUri?: string,
): Promise<SendDiagnosticSnapshot> {
  const probe = serverUri ? RPCModule.probeServerInfo(serverUri) : null;
  const caughtUp = RPCModule.syncCaughtUpInfo();
  const performance = RPCModule.getConfigWalletPerformanceInfo();
  const height = RPCModule.getLatestBlockWalletInfo();
  const spendable = RPCModule.getSpendableBalanceTotalInfo();
  const balance = RPCModule.getBalanceInfo();
  const sync = RPCModule.statusSyncInfo();
  const [
    nodeProbeOutcome,
    nodeProbeHeight,
    nodeProbeLatencyMs,
    syncCaughtUp,
    performanceLevel,
    walletHeight,
    spendableAtomic,
    confirmedIronwoodAtomic,
    confirmedOrchardAtomic,
    confirmedSaplingAtomic,
    syncOutputsPercent,
    syncBlocksScanned,
    syncSessionBlocksScanned,
    syncBlocksTotal,
    syncRanges,
  ] = await Promise.all([
    probe ? read(probe, 'outcome') : Promise.resolve(invalid),
    probe ? read(probe, 'block_height') : Promise.resolve(invalid),
    probe ? read(probe, 'latency_ms') : Promise.resolve(invalid),
    read(caughtUp, 'caught_up'),
    read(performance, 'performance_level'),
    read(height, 'height'),
    read(spendable, 'spendable_balance'),
    read(balance, 'confirmed_ironwood_balance'),
    read(balance, 'confirmed_orchard_balance'),
    read(balance, 'confirmed_sapling_balance'),
    read(sync, 'percentage_total_outputs_scanned'),
    read(sync, 'total_blocks_scanned'),
    read(sync, 'session_blocks_scanned'),
    read(sync, 'total_blocks'),
    read(sync, 'scan_ranges'),
  ]);
  return {
    nodeProbeOutcome,
    nodeProbeHeight,
    nodeProbeLatencyMs,
    syncCaughtUp,
    performanceLevel,
    walletHeight,
    spendableAtomic,
    confirmedIronwoodAtomic,
    confirmedOrchardAtomic,
    confirmedSaplingAtomic,
    syncOutputsPercent,
    syncBlocksScanned,
    syncSessionBlocksScanned,
    syncBlocksTotal,
    syncRanges,
  };
}
