import { swapAtoms, type CateSwap } from '@app/walletBackend/catecashSwap';

export function formatUnits(raw: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const fraction = String(raw % scale).padStart(decimals, '0').replace(/0+$/, '');
  return `${raw / scale}${fraction ? '.' + fraction : ''}`;
}

export function swapPair(record: CateSwap): string {
  const atoms = swapAtoms(record);
  return record.role === 'maker'
    ? `${formatUnits(atoms, 6)} Catecoin → ${formatUnits(atoms, 8)} CATE`
    : `${formatUnits(atoms, 8)} CATE → ${formatUnits(atoms, 6)} Catecoin`;
}
