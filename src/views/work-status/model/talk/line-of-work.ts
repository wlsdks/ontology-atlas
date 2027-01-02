import type { CheckKind } from '@/shared/contract/task-asks';

/** What a question, a failure or a refusal was about. */
export type WorkMatter = 'command' | 'change' | 'tool' | 'plan';

/** A step at which the work could have gone another way. */
export type Stop =
  /** `stillStands`: nothing changed since, so the outcome holds for the files as they are. */
  | { is: 'check'; kind: CheckKind; outcome: 'passed' | 'failed' | 'ran-none' | 'not-known'; tests: number | null; stillStands: boolean }
  /** `about`: the command that failed, as far as it is known. */
  | { is: 'failed' | 'refused'; what: WorkMatter; about: string | null };

/** `there`: it was asked in the terminal. `unknown`: nobody can tell what was answered. */
export interface Asked {
  answer: 'allowed' | 'denied' | 'answered' | 'there' | 'unknown';
  what: WorkMatter;
}

/** One thing the agent did, in seconds from the beginning of its turn. */
export interface WorkStep {
  /** `null` where nobody heard it. */
  at: number | null;
  to: number | null;
  does: 'look' | 'edit' | 'run' | 'use';
  /** With their folders, as two of them may have one name. */
  files: readonly string[];
  asked: Asked | null;
  stop: Stop | null;
}

/** What is said of the work in words, in the order it was done. What changed is said once, with every file of the turn. */
export type WorkPart =
  | { is: 'looks' | 'edits' | 'runs' | 'uses'; files: readonly string[]; count: number; at: number }
  | { is: 'stop'; stop: Stop; at: number }
  | { is: 'asked'; asked: Asked; at: number }
  | { is: 'waits'; at: number };

export type Mark = { left: number; width: number } & ({ is: 'edit' | 'asked' } | { is: 'stop'; stop: Stop });
export interface Label {
  part: WorkPart;
  left: number;
  width: number;
}

export type LineOfWork =
  | { form: 'nothing' }
  /** `shown`: what fits in one line of all `parts`. */
  | { form: 'words'; parts: readonly WorkPart[]; shown: readonly WorkPart[] }
  /** `endsAt`: how far its marks reach, behind which stands how long it took. `waitsAt`: where the question that waits stands. */
  | { form: 'line'; parts: readonly WorkPart[]; length: number; endsAt: number; marks: readonly Mark[]; labels: readonly Label[]; waitsAt: number | null };

export interface WorkDone {
  steps: readonly WorkStep[];
  /** In seconds, to its last step while it goes on. */
  took: number;
  /** When the question that is open was asked. */
  waits: number | null;
}

/** As wide as the line may be, in the column at the usual size of text. */
export const WIDE = 636;
/** Of a question no more than this is drawn: how long the person was away is not told. */
const ASKED_SECONDS = 60;
/** With fewer stops and questions than this, words say it sooner. */
const FEWEST_STOPS = 2;
/** In less time than this they would stand on top of each other. */
const SHORTEST_SECONDS = 30;
export const LABEL_GAP = 12;
/** The sign between two parts in words, with the space on either side. */
const BETWEEN_WORDS = 23;
/** Before how long the turn took. */
export const TOOK_GAP = 12;
const MARK_GAP = 2;
const EDIT_WIDTH = 4;
const LEAST_WIDTH = { asked: 10, stop: 16 } as const;
/** The ring of a question that waits, and the space before it. */
const WAITS_WIDTH = 14;

/** 2, 1.5, 1, 0.75, 0.5 and so on, so a line grows by a step that shows and not a little with each thing done. */
function scaleFor(seconds: number, wide: number): number {
  for (let scale = 2; ; scale /= 2) {
    if (scale * seconds <= wide) return scale;
    if (scale * 0.75 * seconds <= wide) return scale * 0.75;
  }
}

const isEdit = ({ does, asked, stop }: WorkStep): boolean => does === 'edit' && stop === null && asked?.answer !== 'denied';
const filesOf = (steps: readonly WorkStep[]): string[] => [...new Set(steps.flatMap(({ files }) => files))];

/** What could have gone another way and what changed. Only where there is neither, what was looked at and run. */
function partsOf(steps: readonly WorkStep[], waits: number | null): WorkPart[] {
  const parts: WorkPart[] = [];
  const edits = steps.filter(isEdit);
  for (const step of steps) {
    const at = step.at ?? 0;
    if (step.asked) parts.push({ is: 'asked', asked: step.asked, at });
    if (step === edits[0]) parts.push({ is: 'edits', files: filesOf(edits), count: edits.length, at });
    if (step.stop) parts.push({ is: 'stop', stop: step.stop, at: step.asked ? (step.to ?? at) : at });
  }
  if (waits !== null) parts.push({ is: 'waits', at: waits });
  if (parts.length > 0) return parts;
  return ([['look', 'looks'], ['run', 'runs'], ['use', 'uses']] as const).flatMap(([does, is]) => {
    const own = steps.filter((step) => step.does === does);
    return own.length === 0 ? [] : [{ is, files: filesOf(own), count: own.length, at: own[0]!.at ?? 0 }];
  });
}

const isFailure = (part: WorkPart): boolean => part.is === 'stop' && (part.stop.is !== 'check' || part.stop.outcome === 'failed');

/** What matters most first: where there is no room for all, the end of it leaves. */
function byWeight(parts: readonly WorkPart[]): WorkPart[] {
  const of = (...kinds: WorkPart['is'][]) => parts.filter(({ is }) => kinds.includes(is));
  const stops = of('stop').reverse();
  return [
    ...of('waits'),
    ...stops.slice(0, 1),
    ...of('edits'),
    ...stops.slice(1).filter(isFailure),
    ...of('asked').reverse(),
    ...stops.slice(1).filter((part) => !isFailure(part)),
    ...of('looks', 'runs', 'uses'),
  ];
}

/** A question is drawn `ASKED_SECONDS` long at most, and two that stood side by side leave the same time out once. */
function drawnTimeOf(steps: readonly WorkStep[]): (seconds: number) => number {
  const away: { from: number; to: number }[] = [];
  for (const { at, to } of steps.filter(({ asked }) => asked !== null).sort((one, other) => one.at! - other.at!)) {
    const from = at! + ASKED_SECONDS;
    if (to! <= from) continue;
    const last = away.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to!);
    else away.push({ from, to: to! });
  }
  return (seconds) => away.reduce((left, { from, to }) => left - Math.max(0, Math.min(seconds, to) - from), seconds);
}

const endOf = ({ left, width }: { left: number; width: number }): number => left + width;

/** Stops and questions stand whole: of two that touch the later one is drawn, but a question only ends sooner. */
function firmMarks(marks: readonly Mark[]): Mark[] {
  const firm: Mark[] = [];
  for (const mark of marks.toSorted((one, other) => one.left - other.left)) {
    const last = firm.at(-1);
    if (last && mark.left < endOf(last) + MARK_GAP) {
      const room = mark.left - MARK_GAP - last.left;
      firm.pop();
      if (last.is === 'asked' && room >= LEAST_WIDTH.asked) firm.push({ ...last, width: room });
    }
    firm.push(mark);
  }
  return firm;
}

/** A change gives way to those and to the change before it. One that began before a stop may stand closer to the one before. */
function editMarks(starts: readonly number[], firm: readonly Mark[], wide: number): Mark[] {
  const edits: Mark[] = [];
  const isFree = (left: number) => left >= 0 && [...firm, ...edits.slice(-1)].every((mark) => left >= endOf(mark) + MARK_GAP || left + EDIT_WIDTH + MARK_GAP <= mark.left);
  for (const start of starts) {
    const from = Math.min(start, wide - EDIT_WIDTH);
    const over = firm.find((mark) => from <= mark.left && from + EDIT_WIDTH + MARK_GAP > mark.left);
    const left = over ? over.left - MARK_GAP - EDIT_WIDTH : from;
    if (isFree(left)) edits.push({ is: 'edit', left, width: EDIT_WIDTH });
  }
  return edits;
}

function marksOf(steps: readonly WorkStep[], x: (seconds: number) => number, wide: number): Mark[] {
  const placed = (mark: { is: 'asked' } | { is: 'stop'; stop: Stop }, from: number, to: number): Mark => {
    const width = Math.min(wide, Math.max(to - from, LEAST_WIDTH[mark.is]));
    return { ...mark, width, left: Math.max(0, Math.min(from, wide - width)) };
  };
  const firm: Mark[] = [];
  const edits: number[] = [];
  for (const step of steps) {
    const { at, to, asked, stop } = step;
    const [from, until] = [x(at!), x(to!)];
    if (asked) firm.push(placed({ is: 'asked' }, from, until));
    // When it began behind the answer is not told, so only its end is drawn.
    if (stop) firm.push(placed({ is: 'stop', stop }, asked ? Math.max(from, until - LEAST_WIDTH.stop) : from, until));
    if (!asked && isEdit(step)) edits.push(from);
  }
  const kept = firmMarks(firm);
  return [...editMarks(edits, kept, wide), ...kept];
}

/**
 * How the work of a turn is drawn in one line: as a line in time where there are several stops, every time is known
 * and it can name as much as words would, else as words, or not at all. `widthOf` is how wide the words of a part stand, `tookWidth` those of how long
 * the turn took, where that is told.
 */
export function lineOfWork({ steps, took, waits }: WorkDone, { wide = WIDE, tookWidth = 0, widthOf }: { wide?: number; tookWidth?: number; widthOf: (part: WorkPart) => number }): LineOfWork {
  if (steps.length === 0 && waits === null) return { form: 'nothing' };
  const parts = partsOf(steps, waits);
  const forTook = tookWidth === 0 ? 0 : tookWidth + TOOK_GAP;
  const isTimed = steps.every(({ at, to }) => at !== null && to !== null);
  const stops = parts.filter(({ is }) => is === 'stop' || is === 'asked' || is === 'waits').length;
  const inWords = (): LineOfWork & { form: 'words' } => {
    let room = wide + BETWEEN_WORDS - forTook;
    const kept = new Set<WorkPart>();
    for (const part of byWeight(parts)) {
      const width = widthOf(part) + BETWEEN_WORDS;
      // One that is wider than the whole line is cut in it.
      if (width > room && kept.size > 0) continue;
      room -= width;
      kept.add(part);
    }
    return { form: 'words', parts, shown: parts.filter((part) => kept.has(part)) };
  };
  if (!isTimed || stops < FEWEST_STOPS || took < SHORTEST_SECONDS) return inWords();
  const drawnTime = drawnTimeOf(steps);
  const end = Math.max(took, waits ?? 0);
  const room = wide - (waits === null ? forTook : WAITS_WIDTH);
  const scale = scaleFor(drawnTime(end), room);
  const x = (seconds: number) => drawnTime(seconds) * scale;
  const labels: Label[] = [];
  for (const part of byWeight(parts)) {
    const width = Math.min(widthOf(part), wide);
    const left = Math.max(0, Math.min(x(part.at), wide - width));
    if (labels.every((label) => left + width + LABEL_GAP <= label.left || endOf(label) + LABEL_GAP <= left)) labels.push({ part, left, width });
  }
  // A mark without its name says little: where words have room for all of it and the line has not, words say it.
  if (labels.length < parts.length) {
    const words = inWords();
    if (words.shown.length === parts.length) return words;
  }
  const marks = marksOf(steps, x, room);
  const length = x(end);
  return { form: 'line', parts, length, endsAt: Math.max(length, ...marks.map(endOf)), marks, labels, waitsAt: waits === null ? null : x(waits) + MARK_GAP };
}
