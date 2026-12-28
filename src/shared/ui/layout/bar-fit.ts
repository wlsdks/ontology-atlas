/**
 * What gives way in a title bar that is too narrow, in one order: the actions' words, the folder's
 * name, the page's fact, and last the tabs, which take a row of their own under the bar. The page's
 * name never leaves.
 */

/** 0 with everything whole, 1 with the actions as icons, 2 without the folder's name too. */
export type BarLevel = 0 | 1 | 2;
/** `away`: the fact stands under the bar, or it or the presses left whole, as the page has it. */
export interface BarForm {
  tabs: 'bar' | 'below';
  isLastAway: boolean;
  level: BarLevel;
}

export const WHOLE: BarForm = { tabs: 'bar', isLastAway: false, level: 0 };
const LEVELS: readonly BarLevel[] = [0, 1, 2];

/**
 * The first form that fits. `isRoomy` says whether the row holds its children in a form, with every
 * text whole or with the texts that may be cut as short as they go. It is asked for no more than one
 * form at a time, so the answer never depends on the form the bar stands in.
 *
 * Complexity: at most 16 questions, one for a bar with room.
 */
export function fitBar({ hasTabs, hasLast, isRoomy }: {
  hasTabs: boolean;
  /** Something may leave after the folder's name: the fact, or the presses. */
  hasLast: boolean;
  isRoomy: (form: BarForm, texts: 'whole' | 'cut') => boolean;
}): BarForm {
  let form = WHOLE;
  for (const tabs of hasTabs ? (['bar', 'below'] as const) : (['bar'] as const)) {
    for (const isLastAway of hasLast ? [false, true] : [false]) {
      for (const level of LEVELS) {
        form = { tabs, isLastAway, level };
        if (isRoomy(form, 'whole')) return form;
      }
      if (isRoomy(form, 'cut')) return form;
    }
  }
  return form;
}
