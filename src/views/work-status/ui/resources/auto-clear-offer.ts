import type { BuildOutputRead } from '@/shared/contract/work-status';

import { clearableGb } from './disk-row';

/** A pile worth a word on a disk with room, and on one that fills. */
const PILE_GB = 20;
const PILE_ON_A_FULL_DISK_GB = 5;
const FULL_SHARE = 0.2;

/** Free space that has to go before every build is read again: until then the pile cannot have grown by much. */
const GONE_BYTES = 10_000_000_000;

type Offered = Extract<BuildOutputRead, { kind: 'offered' }>;

/** The GB the offer names; `null` while there is nothing worth one. */
export function offeredGb({ figure, freeBytes, diskBytes }: Offered): number | null {
  if (figure === null) return null;
  const pile = clearableGb(figure.wholeProfileBytes);
  return pile >= (freeBytes < diskBytes * FULL_SHARE ? PILE_ON_A_FULL_DISK_GB : PILE_GB) ? pile : null;
}

/** Whether the builds are worth reading: the first time, then once free space fell. `measuredAtFree`: what was free then. */
export const isWorthMeasuring = ({ freeBytes }: Offered, measuredAtFree: number | null): boolean =>
  measuredAtFree === null || measuredAtFree - freeBytes >= GONE_BYTES;
