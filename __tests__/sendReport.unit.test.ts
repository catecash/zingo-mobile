jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: {
    getLatestBlockWalletInfo: jest.fn(),
    probeServerInfo: jest.fn(),
    syncCaughtUpInfo: jest.fn(),
    getConfigWalletPerformanceInfo: jest.fn(),
    getSpendableBalanceTotalInfo: jest.fn(),
    getBalanceInfo: jest.fn(),
    statusSyncInfo: jest.fn(),
  },
}));

import RPCModule from '@app/RPCModule';
import { TotalBalanceClass } from '@app/wallet/classes';
import { readSendDiagnosticSnapshot } from '@app/walletBackend/utils/sendDiagnosticSnapshot';
import { sendReport } from '@screens/Send/sendReport';

test('Tests that the copied report compares the screen balance with fresh native readings when a send has zero available funds and excludes unrelated wallet fields.', async () => {
  jest
    .mocked(RPCModule.probeServerInfo)
    .mockResolvedValue('{"outcome":"verified","chain_name":"catecash-mainnet","block_height":19121,"latency_ms":315}');
  jest
    .mocked(RPCModule.syncCaughtUpInfo)
    .mockResolvedValue('{"caught_up":false,"percent":99}');
  jest.mocked(RPCModule.getConfigWalletPerformanceInfo).mockResolvedValue('{"performance_level":"Medium"}');
  jest
    .mocked(RPCModule.getLatestBlockWalletInfo)
    .mockResolvedValue('{"height":19120,"seed":"private phrase"}');
  jest
    .mocked(RPCModule.getSpendableBalanceTotalInfo)
    .mockResolvedValue(
      '{"spendable_balance":10000000000,"address":"private address"}',
    );
  jest
    .mocked(RPCModule.getBalanceInfo)
    .mockResolvedValue(
      '{"confirmed_ironwood_balance":"20000000000","confirmed_orchard_balance":"0","confirmed_sapling_balance":"0","memo":"private memo"}',
    );
  jest
    .mocked(RPCModule.statusSyncInfo)
    .mockResolvedValue('{"percentage_total_outputs_scanned":100,"total_blocks_scanned":900,"session_blocks_scanned":20,"total_blocks":1000,"scan_ranges":[{"priority":"Scanning","start_block":"901","end_block":"1000"}]}');
  const balance = new TotalBalanceClass();
  balance.catecashAtomic = {
    total: '20000000000',
    ironwood: '20000000000',
    orchard: '0',
    sapling: '0',
    transparent: '0',
    confirmedIronwood: '20000000000',
    confirmedOrchard: '0',
    confirmedSapling: '0',
    confirmedTransparent: '0',
  };
  const report = sendReport({
    at: '2026-11-30T02:30:00.000Z',
    chain: 'catecash-mainnet',
    bindingVersion: 'test-binding',
    serverTip: 19121,
    birthday: 18000,
    connected: true,
    balance,
    sync: { percentage_total_outputs_scanned: 99 },
    pendingTransfer: false,
    mixnet: { kind: 'absent' },
    available: 0,
    availableStatus: 'syncing',
    recipientStatus: 'valid',
    amountValid: true,
    feePending: false,
    spendableError: false,
    proposalError: false,
    native: await readSendDiagnosticSnapshot('https://wallet.catecash.com:443'),
  });

  expect(report).toContain('send_available: 0');
  expect(report).toContain('send_available_status: syncing');
  expect(report).toContain('recipient_status: valid');
  expect(report).toContain('native_spendable_atomic: 10000000000');
  expect(report).toContain('native_wallet_height: 19120');
  expect(report).toContain('native_node_probe_outcome: verified');
  expect(report).toContain('native_node_probe_height: 19121');
  expect(report).toContain('native_node_probe_latency_ms: 315');
  expect(report).toContain('native_sync_caught_up: false');
  expect(report).toContain('native_performance_level: Medium');
  expect(report).toContain('native_sync_blocks_scanned: 900');
  expect(report).toContain('native_sync_session_blocks_scanned: 20');
  expect(report).toContain('native_sync_blocks_total: 1000');
  expect(report).toContain('native_sync_ranges: Scanning 901-1000');
  expect(report).not.toMatch(/private phrase|private address|private memo/);
});

test('Tests that a report remains copyable when a native wallet read stalls.', async () => {
  jest.useFakeTimers();
  jest.mocked(RPCModule.probeServerInfo).mockResolvedValue('{"outcome":"noAnswer"}');
  jest.mocked(RPCModule.syncCaughtUpInfo).mockResolvedValue('{"caught_up":false}');
  jest.mocked(RPCModule.getConfigWalletPerformanceInfo).mockResolvedValue('{"performance_level":"Medium"}');
  jest
    .mocked(RPCModule.getLatestBlockWalletInfo)
    .mockImplementation(() => new Promise(() => {}));
  jest
    .mocked(RPCModule.getSpendableBalanceTotalInfo)
    .mockResolvedValue('{"spendable_balance":0}');
  jest.mocked(RPCModule.getBalanceInfo).mockResolvedValue('{}');
  jest.mocked(RPCModule.statusSyncInfo).mockResolvedValue('{}');

  const snapshot = readSendDiagnosticSnapshot('https://wallet.catecash.com:443');
  await jest.advanceTimersByTimeAsync(60000);
  const readings = await snapshot;
  expect(readings.walletHeight.status).toBe('timeout');
  expect(readings.spendableAtomic).toEqual({ status: 'ok', value: '0' });
  expect(readings.nodeProbeOutcome).toEqual({ status: 'ok', value: 'noAnswer' });
  jest.useRealTimers();
});
