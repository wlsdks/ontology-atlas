import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

export type Panel = 'list' | 'result';
export type OpenPanels = Readonly<Record<Panel, boolean>>;

/** What the person chose: both panels of a wide window, and the one that stands in a narrow window. */
export interface PanelChoice {
  readonly wide: OpenPanels;
  readonly narrow: Panel | 'none';
}

const RAIL = 64;
export const LIST_WIDTH = 248;
const RESULT_LEAST = 380;
const AGENT_COLUMNS = 80;
const AGENT_INSETS = 36;

/** The narrowest window in which both panels leave the agent 80 columns of letters `cell` pixels wide. */
export const bothStandFrom = (cell: number): number => RAIL + LIST_WIDTH + RESULT_LEAST + AGENT_COLUMNS * cell + AGENT_INSETS;

export const FIRST_CHOICE: PanelChoice = { wide: { list: true, result: true }, narrow: 'list' };

export const openPanels = ({ wide, narrow }: PanelChoice, isWide: boolean): OpenPanels =>
  isWide ? wide : { list: narrow === 'list', result: narrow === 'result' };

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
