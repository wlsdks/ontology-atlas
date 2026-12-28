import { FOCUS_CLASS } from '../work-classes';

export const COLUMN_CLASS = 'mx-auto w-[min(100%-3rem,clamp(41.5rem,39vw,45rem))]';
/** The act, what it was about, and what it came to where that is not the usual. */
export const STEP_CLASS = 'grid w-full grid-cols-[7.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 text-left text-body leading-body';
export const CODE_CLASS = 'font-terminal text-code leading-code [font-variant-ligatures:none]';
export const PRESSED_CLASS = `rounded-micro transition-colors ${FOCUS_CLASS}`;
