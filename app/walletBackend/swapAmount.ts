export const MIN_OFFER_ATOMS = 1_000_000n;
export const MAX_OFFER_ATOMS = 20_000_000_000_000n;

export function validOfferAtoms(atoms: bigint): boolean {
  return atoms >= MIN_OFFER_ATOMS && atoms <= MAX_OFFER_ATOMS;
}

export function parseOfferAmount(input: string): bigint | undefined {
  const matched = /^(\d+)(?:\.(\d{1,6}))?$/.exec(input.trim());
  if (!matched) return undefined;
  const atoms = BigInt(matched[1]) * 1_000_000n +
    BigInt((matched[2] ?? '').padEnd(6, '0'));
  return validOfferAtoms(atoms) ? atoms : undefined;
}
