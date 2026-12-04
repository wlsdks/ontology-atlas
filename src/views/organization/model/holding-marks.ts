import type { ChartHold, ChartHolding } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

export const HOLDS: readonly ChartHold[] = ['decides', 'owns', 'opensAccess', 'does'];

/**
 * The marks on a seat or a room's header, by kind in `HOLDS` order: each holding whose accounts
 * differ by name, first; then, per kind, the holdings whose accounts agree as one mark with their
 * count.
 */
export type HoldingMark =
  | { kind: 'differs'; holding: ChartHolding }
  | { kind: 'group'; hold: ChartHold; holdings: ChartHolding[] };

export function holdingMarks(holds: readonly ChartHolding[]): HoldingMark[] {
  const marks: HoldingMark[] = [];
  for (const hold of HOLDS) {
    for (const holding of holds) if (holding.hold === hold && holding.differs) marks.push({ kind: 'differs', holding });
  }
  for (const hold of HOLDS) {
    const holdings = holds.filter((holding) => holding.hold === hold && !holding.differs);
    if (holdings.length > 0) marks.push({ kind: 'group', hold, holdings });
  }
  return marks;
}
