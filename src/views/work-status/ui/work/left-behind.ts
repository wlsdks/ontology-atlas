import type { LeftBehind } from '@/shared/lib/started-work/started-work-link';

/** Every folder and branch a start made and could not clear away, each once. */
export const namesOf = (left: readonly LeftBehind[]): string[] => [...new Set(left.flatMap(({ folder, branch }) => [folder, branch]).filter((part) => part !== null))];
