import type { TotalBalanceClass } from '@app/wallet/classes';
import type { RPCSyncStatusType } from '@app/walletBackend/types/RPCSyncStatusType';
import type { MixnetView } from '@app/walletBackend/transforms/mixnetView';
import type { SendDiagnosticSnapshot } from '@app/walletBackend/utils/sendDiagnosticSnapshot';

type SendReportInput = {
  at: string;
  chain: string;
  bindingVersion: string;
  serverTip: number;
  birthday: number;
  connected: boolean | null;
  balance: TotalBalanceClass | null;
  sync: RPCSyncStatusType;
  pendingTransfer: boolean;
  mixnet: MixnetView;
  available: number;
  spendableError: boolean;
  proposalError: boolean;
  native: SendDiagnosticSnapshot;
};

export function sendReport(input: SendReportInput): string {
  const { balance, sync, mixnet } = input;
  const ranges = sync.scan_ranges || [];
  const pool = balance?.catecashAtomic;
  const native = input.native;
  const reading = (name: string, entry: { status: string; value: string }) =>
    `${name}: ${entry.status === 'ok' ? entry.value : entry.status}`;

  return [
    'zingo send balance report',
    `time_utc: ${input.at}`,
    `chain: ${input.chain}`,
    `binding_version: ${input.bindingVersion}`,
    `server_tip: ${input.serverTip}`,
    `wallet_birthday: ${input.birthday}`,
    `device_connected: ${input.connected}`,
    `mixnet: ${mixnet.kind === 'transport' ? mixnet.statusKey : 'absent'}`,
    `mixnet_send_blocked: ${mixnet.kind === 'transport' ? mixnet.sendBlocked : false}`,
    `pending_transfer: ${input.pendingTransfer}`,
    `total_spendable: ${balance?.totalSpendableBalance ?? 'unavailable'}`,
    `send_available: ${input.available}`,
    `spendable_query_error: ${input.spendableError}`,
    `proposal_error: ${input.proposalError}`,
    reading('native_wallet_height', native.walletHeight),
    reading('native_spendable_atomic', native.spendableAtomic),
    reading('native_confirmed_ironwood_atomic', native.confirmedIronwoodAtomic),
    reading('native_confirmed_orchard_atomic', native.confirmedOrchardAtomic),
    reading('native_confirmed_sapling_atomic', native.confirmedSaplingAtomic),
    reading('native_sync_outputs_percent', native.syncOutputsPercent),
    `ironwood_total_atomic: ${pool?.ironwood ?? 'unavailable'}`,
    `ironwood_confirmed_atomic: ${pool?.confirmedIronwood ?? 'unavailable'}`,
    `orchard_total_atomic: ${pool?.orchard ?? 'unavailable'}`,
    `orchard_confirmed_atomic: ${pool?.confirmedOrchard ?? 'unavailable'}`,
    `sapling_total_atomic: ${pool?.sapling ?? 'unavailable'}`,
    `sapling_confirmed_atomic: ${pool?.confirmedSapling ?? 'unavailable'}`,
    `transparent_total_atomic: ${pool?.transparent ?? 'unavailable'}`,
    `transparent_confirmed_atomic: ${pool?.confirmedTransparent ?? 'unavailable'}`,
    `sync_start_height: ${sync.sync_start_height ?? 'unavailable'}`,
    `blocks_scanned: ${sync.total_blocks_scanned ?? 'unavailable'}/${sync.total_blocks ?? 'unavailable'}`,
    `outputs_scanned: ${sync.total_outputs_scanned ?? 'unavailable'}/${sync.total_outputs ?? 'unavailable'}`,
    `outputs_scanned_percent: ${sync.percentage_total_outputs_scanned ?? 'unavailable'}`,
    `scan_ranges: ${ranges.length}`,
    ...ranges
      .slice(-20)
      .map(
        range =>
          `range: ${range.priority} ${range.start_block}-${range.end_block}`,
      ),
    ranges.length > 20 ? `earlier_ranges_omitted: ${ranges.length - 20}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
