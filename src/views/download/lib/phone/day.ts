/** One day with five tasks, as a phone's window of the app tells it: what stands in the list at each step. */

export const DAY_STEPS = ['handOff', 'answer', 'check', 'overlap', 'merge'] as const;
export type DayStep = (typeof DAY_STEPS)[number];
/** `start` is the window before the first task is handed over. */
export type DayMoment = 'start' | DayStep;
export type DayTask = 'ship' | 'refund' | 'search' | 'stock' | 'photos';
export type Answer = 'allowed' | 'denied';

export interface DayRow {
  task: DayTask;
  is: 'works' | 'asks' | 'done';
  /** The step is about it. */
  isLit: boolean;
}

/** A question stands on top; a new task comes in over the rest, and so does one that has just ended. */
const ORDER: Readonly<Record<DayMoment, readonly DayTask[]>> = {
  start: ['refund', 'search', 'stock', 'photos'],
  handOff: ['ship', 'refund', 'search', 'stock', 'photos'],
  answer: ['refund', 'ship', 'search', 'stock', 'photos'],
  check: ['ship', 'search', 'stock', 'photos', 'refund'],
  overlap: ['ship', 'search', 'stock', 'photos', 'refund'],
  merge: ['refund', 'ship', 'search', 'stock', 'photos'],
};
const LIT: Readonly<Record<DayMoment, readonly DayTask[]>> = { start: [], handOff: ['ship'], answer: ['refund'], check: ['ship'], overlap: ['ship', 'search'], merge: ['refund'] };
const ENDED: readonly DayMoment[] = ['check', 'overlap', 'merge'];

export function rowsAt(moment: DayMoment, answer: Answer | null): readonly DayRow[] {
  const isOver = ENDED.includes(moment);
  const stateOf = (task: DayTask): DayRow['is'] => {
    if (isOver && (task === 'ship' || task === 'refund')) return 'done';
    return task === 'refund' && answer === null ? 'asks' : 'works';
  };
  return ORDER[moment].map((task) => ({ task, is: stateOf(task), isLit: LIT[moment].includes(task) }));
}

export const countOf = (rows: readonly DayRow[], is: DayRow['is']) => rows.filter((row) => row.is === is).length;

/** The section of the page an address names, where a phone tells it under another name. */
const TOLD_IN: Readonly<Record<string, DayStep | 'rest'>> = {
  tasks: 'handOff',
  waiting: 'answer',
  report: 'check',
  overlap: 'overlap',
  merge: 'merge',
  accounts: 'rest',
  'step-1': 'handOff',
  'step-2': 'answer',
  'step-3': 'check',
  'step-4': 'overlap',
  'step-5': 'merge',
  'step-6': 'rest',
};
export const toldIn = (hash: string): DayStep | 'rest' | null => (Object.hasOwn(TOLD_IN, hash) ? TOLD_IN[hash]! : null);
