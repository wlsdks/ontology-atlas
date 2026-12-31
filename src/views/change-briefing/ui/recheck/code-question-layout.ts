import { cn } from '@/shared/lib/cn';

/**
 * A question about code in a pane from 60rem: the description beside what changed, each scrolling alone.
 * Under it both stand in the one scroller of the question. Only `DescriptionBesideCode` names the container `code`.
 */
export const SIDE_SCROLL = 'min-w-0 @min-[60rem]/code:min-h-0 @min-[60rem]/code:overflow-y-auto';
export const GUTTER = 'px-8 @max-[60rem]/code:px-6';
export const ONLY_WIDE = '@max-[60rem]/code:hidden';
export const ONLY_NARROW = '@min-[60rem]/code:hidden';

/** One part of the evidence: a line across its whole width under each. */
export const PART = 'border-b border-[color:var(--color-divider)] last:border-b-0';
export const EVIDENCE_GUTTER = 'px-5 @max-[60rem]/code:px-6';
/** The heading of a part, which stays while its lines pass under it. */
export const PART_HEAD = `sticky top-0 z-1 min-h-10 rounded-none bg-[color:var(--color-panel)] text-left outline-offset-[-2px] ${EVIDENCE_GUTTER}`;
/** Number, sign and text of one line of code. */
export const CODE_LINE = 'grid min-w-0 grid-cols-[2.75rem_0.875rem_minmax(0,1fr)]';
/** The answers under the text and the code, which take at most two fifths of the window. */
export const ANSWERS_FOOT = cn('flex max-h-[40dvh] flex-none flex-col border-t border-[color:var(--color-divider)] py-3.5', GUTTER);
