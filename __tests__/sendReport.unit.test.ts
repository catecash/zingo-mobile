jest.mock('@app/RPCModule', () => ({
  __esModule: true,
  default: {
    getLatestBlockWalletInfo: jest.fn(),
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
    .mockResolvedValue('{"percentage_total_outputs_scanned":100}');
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
    spendableError: false,
    proposalError: false,
    native: await readSendDiagnosticSnapshot(),
  });

  expect(report).toContain('send_available: 0');
  expect(report).toContain('native_spendable_atomic: 10000000000');
  expect(report).toContain('native_wallet_height: 19120');
  expect(report).not.toMatch(/private phrase|private address|private memo/);
});

test('Tests that a report remains copyable when a native wallet read stalls.', async () => {
  jest.useFakeTimers();
  jest
    .mocked(RPCModule.getLatestBlockWalletInfo)
    .mockImplementation(() => new Promise(() => {}));
  jest
    .mocked(RPCModule.getSpendableBalanceTotalInfo)
    .mockResolvedValue('{"spendable_balance":0}');
  jest.mocked(RPCModule.getBalanceInfo).mockResolvedValue('{}');
  jest.mocked(RPCModule.statusSyncInfo).mockResolvedValue('{}');

  const snapshot = readSendDiagnosticSnapshot();
  await jest.advanceTimersByTimeAsync(5000);
  expect((await snapshot).walletHeight.status).toBe('timeout');
  jest.useRealTimers();
});
