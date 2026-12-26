import { writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

import type { GrayAreaSelection } from './use-gray-area-check';

type Opening = Pick<GrayAreaSelection, 'key'>;

/** What an opening checks, where its result and what the person looked at in it stand while they are on another screen. */
export const selectionMemoryKey = ({ key }: Opening) => `gray-area-selection:${key}`;
export const checkMemoryKey = ({ key }: Opening) => `gray-area-check:${key}`;
export const viewMemoryKey = ({ key }: Opening) => `gray-area-view:${key}`;

/** Closing the panel ends its check: nothing of the code it read stays in memory. */
export function forgetGrayArea(opening: Opening): void {
  writeArrivalMemory(selectionMemoryKey(opening), undefined);
  writeArrivalMemory(checkMemoryKey(opening), undefined);
  writeArrivalMemory(viewMemoryKey(opening), undefined);
}
