import type { CheckKind } from '@/shared/contract/task-asks';

/** What a question, a failure or a refusal was about. */
export type WorkMatter = 'command' | 'change' | 'tool' | 'plan';

/** A step at which the work could have gone another way. */
export type Stop =
  /** `stillStands`: nothing changed since, so the outcome holds for the files as they are. */
  | { is: 'check'; kind: CheckKind; outcome: 'passed' | 'failed' | 'ran-none' | 'not-known'; tests: number | null; stillStands: boolean }
  | { is: 'failed' | 'refused'; what: WorkMatter };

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
  files: readonly string[];
  asked: Asked | null;
  stop: Stop | null;
}

/** What is said of the work in words, in the order it was done. */
export type WorkPart =
  | { is: 'looks' | 'edits' | 'runs' | 'uses'; files: readonly string[]; count: number; at: number }
  | { is: 'stop'; stop: Stop; at: number }
  | { is: 'asked'; asked: Asked; at: number }
  | { is: 'waits'; at: number };

export type Mark = { left: number; width: number } & ({ is: 'look' | 'run' | 'edit' | 'asked' } | { is: 'stop'; stop: Stop });
export interface Label {
  part: WorkPart;
  left: number;
  width: number;
}

export type LineOfWork =
  | { form: 'nothing' }
  /** `shown`: what fits in one line of all `parts`. */
  | { form: 'words'; parts: readonly WorkPart[]; shown: readonly WorkPart[] }
  /** `waitsAt`: where the question that waits stands. */
  | { form: 'line'; parts: readonly WorkPart[]; length: number; marks: readonly Mark[]; labels: readonly Label[]; waitsAt: number | null };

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
const FEWEST_STEPS = 4;
const SHORTEST_SECONDS = 30;
/** With more steps than this, what was only looked at and plain commands leave. */
const MOST_DRAWN_WHOLE = 40;
export const LABEL_GAP = 12;
/** The sign between two parts in words, with the space on either side. */
const BETWEEN_WORDS = 23;
const MARK_GAP = 2;
const LEAST_WIDTH = { look: 4, run: 4, edit: 4, asked: 10, stop: 16 } as const;
/** The ring of a question that waits, and the space before it. */
const WAITS_WIDTH = 14;

/** 2, 1.5, 1, 0.75, 0.5 and so on, so a line grows by a step that shows and not a little with each thing done. */
function scaleFor(seconds: number, wide: number): number {
  for (let scale = 2; ; scale /= 2) {
    if (scale * seconds <= wide) return scale;
    if (scale * 0.75 * seconds <= wide) return scale * 0.75;
  }
}

const GROUP_OF = { look: 'looks', edit: 'edits', run: 'runs', use: 'uses' } as const;

/** What was done between two stops is one part of each kind. */
function partsOf(steps: readonly WorkStep[], waits: number | null): WorkPart[] {
  const parts: WorkPart[] = [];
  let groups: Partial<Record<WorkStep['does'], { place: number; steps: WorkStep[] }>> = {};
  for (const step of steps) {
    const at = step.at ?? 0;
    if (step.asked) parts.push({ is: 'asked', asked: step.asked, at });
    if (step.stop) parts.push({ is: 'stop', stop: step.stop, at: step.asked ? (step.to ?? at) : at });
    if (step.asked || step.stop) {
      groups = {};
      continue;
    }
    const group = (groups[step.does] ??= { place: parts.length, steps: [] });
    group.steps.push(step);
    const files = [...new Set(group.steps.flatMap((each) => each.files))];
    parts[group.place] = { is: GROUP_OF[step.does], files, count: group.steps.length, at: group.steps[0]!.at ?? 0 };
  }
  return waits === null ? parts : [...parts, { is: 'waits', at: waits }];
}

const isFailure = (part: WorkPart): boolean => part.is === 'stop' && (part.stop.is !== 'check' || part.stop.outcome === 'failed');

/** What matters most first: where there is no room for all, the end of it leaves. */
function byWeight(parts: readonly WorkPart[], isWhole: boolean): WorkPart[] {
  const of = (...kinds: WorkPart['is'][]) => parts.filter(({ is }) => kinds.includes(is));
  const stops = of('stop').reverse();
  const edits = parts.flatMap((part) => (part.is === 'edits' ? [part] : [])).sort((one, other) => other.count - one.count);
  return [
    ...of('waits'),
    ...stops.slice(0, 1),
    ...stops.slice(1).filter(isFailure),
    ...of('asked').reverse(),
    ...edits,
    ...stops.slice(1).filter((part) => !isFailure(part)),
    ...(isWhole ? [...of('looks'), ...of('runs', 'uses')] : []),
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

/** Everything else gives way to those, and marks of one kind that touch become one. */
function softMarks(marks: readonly Mark[], firm: readonly Mark[]): Mark[] {
  const soft: Mark[] = [];
  for (const mark of marks) {
    let { width } = mark;
    const near = firm.find((one) => mark.left < endOf(one) + MARK_GAP && mark.left + width + MARK_GAP > one.left);
    if (near) {
      width = near.left - MARK_GAP - mark.left;
      if (width < MARK_GAP) continue;
    }
    const last = soft.at(-1);
    const touches = last !== undefined && mark.left < endOf(last) + MARK_GAP && !firm.some(({ left }) => left > last.left && left < mark.left);
    if (!touches) soft.push({ ...mark, width });
    else if (last.is === mark.is) last.width = Math.max(last.width, mark.left + width - last.left);
    else if (mark.is === 'edit') soft[soft.length - 1] = { ...mark, width };
  }
  return soft;
}

function marksOf(steps: readonly WorkStep[], x: (seconds: number) => number, wide: number, isWhole: boolean): Mark[] {
  const placed = (mark: { is: 'look' | 'run' | 'edit' | 'asked' } | { is: 'stop'; stop: Stop }, from: number, to: number): Mark => {
    const width = Math.min(wide, Math.max(to - from, LEAST_WIDTH[mark.is]));
    return { ...mark, width, left: Math.max(0, Math.min(from, wide - width)) };
  };
  const [firm, soft]: [Mark[], Mark[]] = [[], []];
  for (const { at, to, does, asked, stop } of steps) {
    const [from, until] = [x(at!), x(to!)];
    if (asked) firm.push(placed({ is: 'asked' }, from, until));
    // When it began behind the answer is not told, so only its end is drawn.
    if (stop) firm.push(placed({ is: 'stop', stop }, asked ? Math.max(from, until - LEAST_WIDTH.stop) : from, until));
    if (asked || stop) continue;
    if (does === 'edit') soft.push(placed({ is: 'edit' }, from, until));
    else if (isWhole) soft.push(placed({ is: does === 'look' ? 'look' : 'run' }, from, until));
  }
  const kept = firmMarks(firm);
  return [...softMarks(soft, kept), ...kept];
}

/**
 * How the work of a turn is drawn in one line: as a line in time, as words where the time is not known or there is too
 * little of it, or not at all. `widthOf` is how wide the words of a part stand.
 */
export function lineOfWork({ steps, took, waits }: WorkDone, { wide = WIDE, widthOf }: { wide?: number; widthOf: (part: WorkPart) => number }): LineOfWork {
  if (steps.length === 0 && waits === null) return { form: 'nothing' };
  const parts = partsOf(steps, waits);
  const isTimed = steps.every(({ at, to }) => at !== null && to !== null);
  if (!isTimed || steps.length < FEWEST_STEPS || took < SHORTEST_SECONDS) {
    let room = wide + BETWEEN_WORDS;
    const kept = new Set<WorkPart>();
    for (const part of byWeight(parts, true)) {
      const width = widthOf(part) + BETWEEN_WORDS;
      // One that is wider than the whole line is cut in it.
      if (width > room && kept.size > 0) continue;
      room -= width;
      kept.add(part);
    }
    return { form: 'words', parts, shown: parts.filter((part) => kept.has(part)) };
  }
  const isWhole = steps.length <= MOST_DRAWN_WHOLE;
  const drawnTime = drawnTimeOf(steps);
  const end = Math.max(took, waits ?? 0);
  const room = waits === null ? wide : wide - WAITS_WIDTH;
  const scale = scaleFor(drawnTime(end), room);
  const x = (seconds: number) => drawnTime(seconds) * scale;
  const labels: Label[] = [];
  for (const part of byWeight(parts, isWhole)) {
    const width = Math.min(widthOf(part), wide);
    const left = Math.max(0, Math.min(x(part.at), wide - width));
    if (labels.every((label) => left + width + LABEL_GAP <= label.left || endOf(label) + LABEL_GAP <= left)) labels.push({ part, left, width });
  }
  return { form: 'line', parts, length: x(end), marks: marksOf(steps, x, room, isWhole), labels, waitsAt: waits === null ? null : x(waits) + MARK_GAP };
}
