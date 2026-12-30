import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { forgetKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

/** The changes that no reason names: folded or not by the person, `null` while they left it, and how many are asked for. */
interface Rest {
  isOpen: boolean | null;
  asked: number;
}

const markedOf = (scrollKey: string) => `${scrollKey}:marked`;
const restOf = (scrollKey: string) => `${scrollKey}:rest`;

/** The title that is marked, given back with the place in the text when the person returns. */
export const useMarked = (scrollKey: string, wanted: string | undefined) => useArrivalMemory<string | undefined>(markedOf(scrollKey), wanted);
export const useRest = (scrollKey: string, atFirst: Rest) => useArrivalMemory<Rest>(restOf(scrollKey), atFirst);

/** For a press that names its own place: what is kept under `scrollKey` would win over it. */
export function forgetReading(scrollKey: string): void {
  forgetKeptScroll(scrollKey);
  for (const key of [markedOf(scrollKey), restOf(scrollKey)]) writeArrivalMemory(key, undefined);
}
