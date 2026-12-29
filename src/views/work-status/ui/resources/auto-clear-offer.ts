import type { BuildOutputRead } from '@/shared/contract/work-status';

import { nextStep } from './disk-row';

/** A pile worth a word on a disk with room, and on one that fills. */
const PILE_GB = 20;
const PILE_ON_A_FULL_DISK_GB = 5;
const FULL_SHARE = 0.2;

/** Free space that has to go before every build is read again: until then the pile cannot have grown by much. */
const GONE_BYTES = 10_000_000_000;

type Offered = Extract<BuildOutputRead, { kind: 'offered' }>;

/** The GB the offer names, the same as the panel it leads to; `null` while there is nothing worth one. */
export function offeredGb(disk: Offered): number | null {
  const pile = nextStep(disk)?.sizeGb ?? 0;
  return pile >= (disk.freeBytes < disk.diskBytes * FULL_SHARE ? PILE_ON_A_FULL_DISK_GB : PILE_GB) ? pile : null;
}

/** Whether the builds are worth reading: while nobody has, then once free space fell. `measuredAtFree`: what was free then. */
export const isWorthMeasuring = ({ figure, freeBytes }: Offered, measuredAtFree: number | null): boolean =>
  measuredAtFree === null ? figure === null : measuredAtFree - freeBytes >= GONE_BYTES;
