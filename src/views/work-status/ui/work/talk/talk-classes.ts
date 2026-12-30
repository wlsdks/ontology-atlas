import { FOCUS_CLASS } from '../work-classes';

/** Where the words of a conversation begin and end. */
export const COLUMN_CLASS = 'mx-auto w-[min(100%-3rem,clamp(41.5rem,39vw,45rem))]';
/** Every box of it reaches this far, 1rem beyond the words, so the words inside a box stand in line with the others. */
export const BOXES_CLASS = 'mx-auto w-[min(100%-1rem,clamp(43.5rem,39vw+2rem,47rem))]';
/** With its border, the words of a card begin where the others do. */
export const TALK_CARD_CLASS = 'rounded-panel border border-[color:var(--color-border-soft)] [--card-pad:calc(1rem-1px)]';
/** What a program says, letter for letter. */
export const TERMINAL_CLASS = 'font-terminal text-terminal leading-terminal [font-variant-ligatures:none]';
export const PRESSED_CLASS = `rounded-micro transition-colors ${FOCUS_CLASS}`;
