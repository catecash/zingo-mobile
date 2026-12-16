import { RPCSyncScanRangePriorityStatusEnum } from '@app/walletBackend/enums/RPCSyncScanRangePriorityStatusEnum';
import { RPCSyncStatusType } from '@app/walletBackend/types/RPCSyncStatusType';

// Native sync reports inclusive end heights as decimal strings. A rounded
// percentage can reach 100 while mapping or reorg verification is pending.
export function buyerSyncReady(ss: RPCSyncStatusType, tip: number): boolean {
  const ranges = ss?.scan_ranges;
  return ss?.sessionCaughtUp === true && Number.isSafeInteger(tip) && tip > 0 && (ss.sync_start_height ?? 0) > 0 &&
    !!ranges?.length && ranges.every(r => r.priority === RPCSyncScanRangePriorityStatusEnum.Scanned) &&
    ranges.reduce((max, r) => Math.max(max, Number(r.end_block)), 0) === tip;
}

// True while a scan is running and short of the chain tip. A note only becomes spendable once the scan
// reaches the tip, so spend-dependent work gates on this. An absent or empty
// scan range means no active scan (idle/startup) and reads as false. Callers
// that want to treat startup as busy wrap this themselves (see useSyncStatus).
export function scanInProgress(ss: RPCSyncStatusType): boolean {
  return (
    !!ss.scan_ranges &&
    ss.scan_ranges.length > 0 &&
    (ss.percentage_total_outputs_scanned ??
      ss.percentage_total_blocks_scanned ??
      0) < 100
  );
}

export type RescanState = 'none' | 'started' | 'scanning';

/**
 * Moves a user rescan on with each sync status. It ends only after a status
 * has shown its sync running, so a finished status of the sync the rescan
 * replaced, still in flight, cannot end it at once.
 */
export function rescanStep(
  state: RescanState,
  ss: RPCSyncStatusType,
): RescanState {
  if (state === 'started' && scanInProgress(ss)) {
    return 'scanning';
  }
  if (state === 'scanning' && !!ss.scan_ranges?.length && !scanInProgress(ss)) {
    return 'none';
  }
  return state;
}
