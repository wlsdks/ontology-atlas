import type { CertaintyStep } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** One part of the step mark, in a 12 by 12 box: where it stands and whether it is filled. */
export interface StepPart {
  x: number;
  y: number;
  height: number;
  filled: boolean;
}

const BAR = { width: 2, height: 10, top: 1 } as const;
const BAR_X = [1, 5, 9] as const;

/** How many of the three parts a step fills: firm three, stated two, thin one. */
const FILLED: Readonly<Record<Exclude<CertaintyStep, 'differ'>, number>> = { firm: 3, stated: 2, thin: 1 };

/** The width of every part, for the painter. */
export const STEP_PART_WIDTH = BAR.width;

/**
 * The parts of a step's mark. Firm, stated and thin are three bars of one height, three, two or one
 * of them filled from the left, so the steps read as a count without colour. Accounts that differ are
 * two filled bars set off from each other, one high and one low: a shape of its own, not a count.
 */
export function stepParts(step: CertaintyStep): StepPart[] {
  if (step === 'differ') {
    return [
      { x: 3, y: 0, height: 8, filled: true },
      { x: 7, y: 4, height: 8, filled: true },
    ];
  }
  return BAR_X.map((x, index) => ({ x, y: BAR.top, height: BAR.height, filled: index < FILLED[step] }));
}
