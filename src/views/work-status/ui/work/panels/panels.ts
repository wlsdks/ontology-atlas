import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

export type Panel = 'list' | 'result';
export type OpenPanels = Readonly<Record<Panel, boolean>>;

/** What the person chose: both panels of a wide window, and the one that stands in a narrow window. */
export interface PanelChoice {
  readonly wide: OpenPanels;
  readonly narrow: Panel | 'none';
}

/** Between the page's sheet and the window's right edge, `--page-sheet-gap`. */
const SHEET_GAP = 8;
export const LIST_WIDTH = 280;
const RESULT_MOST = 380;
const RESULT_MOST_REM = 23.75;
const AGENT_COLUMNS = 80;
const AGENT_INSETS = 36;
/** Of a terminal in its box, on both sides together. */
const TERMINAL_INSETS = 48;

/** How two terminals stand: side by side, or one over the other. */
export type PairForm = 'beside' | 'stacked';

/** Side by side where each keeps 80 columns of letters `cell` pixels wide in a middle of `width`. */
export const pairFormIn = (width: number, cell: number): PairForm => (width >= 2 * (AGENT_COLUMNS * cell + TERMINAL_INSETS) + SHEET_GAP ? 'beside' : 'stacked');

/** The width the middle has beside the panels that stand, in a page `width` wide. */
export function middleWidth(width: number, { list, result }: OpenPanels, listWidth: number, windowWidth: number, rem: number): number {
  return width - SHEET_GAP - (list ? listWidth : SHEET_GAP) - (result ? Math.min(Math.max(20 * rem, 0.22 * windowWidth), RESULT_MOST_REM * rem) : SHEET_GAP);
}

/** The narrowest window in which both panels leave the agent 80 columns of letters `cell` pixels wide, beside a rail of `rail`. */
export const bothStandFrom = (cell: number, rail: number): number => rail + SHEET_GAP + LIST_WIDTH + RESULT_MOST + AGENT_COLUMNS * cell + AGENT_INSETS;

/** In root letters, as each panel is drawn at its widest, and the least that is read as a middle. */
export const LIST_REM = 17.5;
const MIDDLE_REM = 36;

/** How many panels stand beside a middle that can still be read. In `none` one stands only as long as the person has it open. */
export type Room = 'both' | 'one' | 'none';

export function roomIn(width: number, { cell, rem, rail }: { cell: number; rem: number; rail: number }): Room {
  const middleBeside = (panels: number) => width - rail - SHEET_GAP - panels;
  if (width >= bothStandFrom(cell, rail) && middleBeside((LIST_REM + RESULT_MOST_REM) * rem) >= MIDDLE_REM * rem) return 'both';
  return middleBeside(LIST_REM * rem) >= MIDDLE_REM * rem ? 'one' : 'none';
}

const MOST_LIST_REM = 26.25;

/** How wide the list may be made: what stands beside it keeps the room that `room` was given for. Never under its usual width. */
export function mostListWidth(width: number, room: Room, { cell, rem, rail }: { cell: number; rem: number; rail: number }): number {
  const beside = room === 'both' ? Math.max(RESULT_MOST + AGENT_COLUMNS * cell + AGENT_INSETS, (RESULT_MOST_REM + MIDDLE_REM) * rem) : room === 'one' ? MIDDLE_REM * rem : 0;
  return Math.max(LIST_REM * rem, Math.min(MOST_LIST_REM * rem, width - rail - SHEET_GAP - beside));
}

export const FIRST_CHOICE: PanelChoice = { wide: { list: true, result: true }, narrow: 'list' };

/** `over`: the panel that was opened where there is room for none. */
export function openPanels({ wide, narrow }: PanelChoice, room: Room, over: Panel | 'none' = 'none'): OpenPanels {
  if (room === 'both') return wide;
  const one = room === 'one' ? narrow : over;
  return { list: one === 'list', result: one === 'result' };
}

/** While two terminals stand the result gives way, and opened again it takes the place of the list where there is room for one. */
export const openBesideTwo = (usual: OpenPanels, room: Room, isResultOpen: boolean): OpenPanels => ({ list: usual.list && (room === 'both' || !isResultOpen), result: isResultOpen });

/** A press on one panel's button. In a narrow window it takes the place of the other. */
export function pressed(choice: PanelChoice, isWide: boolean, panel: Panel): PanelChoice {
  if (isWide) return { ...choice, wide: { ...choice.wide, [panel]: !choice.wide[panel] } };
  return { ...choice, narrow: choice.narrow === panel ? 'none' : panel };
}

/** The window became narrow: of the panels that stood, the list stays before the result. */
export const narrowed = (choice: PanelChoice): PanelChoice => ({ ...choice, narrow: choice.wide.list ? 'list' : choice.wide.result ? 'result' : 'none' });

const KEY = 'work-panels';

export function readChoice(): PanelChoice {
  const kept = readStoredJson(KEY) as { wide?: Partial<OpenPanels>; narrow?: unknown } | null | undefined;
  const narrow = (['list', 'result', 'none'] as const).find((each) => each === kept?.narrow);
  if (typeof kept?.wide?.list !== 'boolean' || typeof kept.wide.result !== 'boolean' || !narrow) return FIRST_CHOICE;
  return { wide: { list: kept.wide.list, result: kept.wide.result }, narrow };
}

export const keepChoice = (choice: PanelChoice): void => void writeStoredJson(KEY, choice);
