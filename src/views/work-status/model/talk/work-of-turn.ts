import type { CheckRun, Does, StepState, TalkLine } from '@/shared/contract/task-asks';

import type { Asked, Stop, WorkDone, WorkMatter, WorkStep } from './line-of-work';
import { isAllowed, planBecame, type AnswerBody, type StepLine, type TalkGroup } from './talk-rows';

/** The checks Atlas saw the agent run, and how each kind stands for the files as they are now. */
export interface ChecksOfTask {
  runs: readonly CheckRun[];
  rows: readonly { stands: string; run: CheckRun }[];
}

/** What was done in a turn, and by step what it came to where that could have gone another way. */
export interface TurnWork extends WorkDone {
  stops: ReadonlyMap<string, Stop>;
}

const DOES: Record<Does, WorkStep['does']> = { read: 'look', search: 'look', change: 'edit', run: 'run', agent: 'use', other: 'use' };
const matterOf = (does: Does): WorkMatter => (does === 'run' ? 'command' : does === 'change' ? 'change' : 'tool');
/** What tells most of one command that ran several checks. */
const WORST_FIRST = ['failed', 'not-known', 'ran-none', 'passed'] as const;

const onOneLine = (command: string): string => command.trim().split(/\s+/).join(' ');
const msOf = (moment: string | null): number | null => (moment === null ? null : Date.parse(moment));

/** A program writes the end of a command to its file a moment after Atlas heard of it. */
const WRITTEN_WITHIN_MS = 2_000;

/** A kept command ends in `…` where it was cut, and has dots where a secret stood. */
function isCommandOf(run: CheckRun, command: string): boolean {
  const [said = ''] = run.command.split(/[…•]/);
  return said === run.command ? said === command : command.startsWith(said);
}

function checkOf({ body: { step, state, startedAt, endedAt } }: StepLine, checks: ChecksOfTask): Stop | null {
  if (step.does !== 'run' || step.command === null) return null;
  const [began, ended] = [msOf(startedAt), msOf(endedAt)];
  const command = step.isCut ? null : onOneLine(step.command);
  // A conversation that is read again from the program's file tells only when a command ended.
  const isReadAgain = (run: CheckRun) => run.command === command && ended !== null && Math.abs(Date.parse(run.endedAt) - ended) < WRITTEN_WITHIN_MS;
  const own = checks.runs.filter((run) => (Date.parse(run.beganAt) === began && (command === null || isCommandOf(run, command))) || (began === ended && isReadAgain(run)));
  const told = WORST_FIRST.flatMap((kind) => own.filter((run) => run.outcome.kind === kind))[0];
  // Its tests passed and something behind them failed, as in `pnpm test && git push`: the command failed.
  if (told?.outcome.kind === 'passed' && state === 'failed') return null;
  if (told) {
    const { outcome } = told;
    const isAs = (run: CheckRun) => checks.rows.some((row) => row.stands === run.outcome.kind && row.run.beganAt === run.beganAt && row.run.kind === run.kind);
    return { is: 'check', kind: told.kind, outcome: outcome.kind, tests: 'tests' in outcome ? outcome.tests : null, stillStands: outcome.kind === 'passed' ? own.every(isAs) : isAs(told) };
  }
  // Atlas keeps the newest run of each command: of one before it only the step itself tells how it ended.
  const later = command === null ? undefined : checks.runs.find((run) => run.command === command);
  return later ? { is: 'check', kind: later.kind, outcome: state === 'failed' ? 'failed' : 'not-known', tests: null, stillStands: false } : null;
}

function askedOf({ asked, answer, step }: AnswerBody, stateOf: ReadonlyMap<string, StepState>): Asked {
  const what = asked.kind === 'plan' ? 'plan' : asked.kind === 'leave' ? matterOf(asked.step.does) : 'tool';
  if (asked.kind === 'plan') {
    const became = planBecame(answer, step === null ? undefined : stateOf.get(step));
    if (became !== 'asked') return { what, answer: became === 'planAllowed' ? 'allowed' : 'denied' };
  }
  if (isAllowed(answer)) return { what, answer: 'allowed' };
  return { what, answer: answer.kind === 'refused' ? 'denied' : answer.kind === 'chose' ? 'answered' : answer.kind === 'elsewhere' ? 'there' : 'unknown' };
}

const isStep = (line: TalkLine): line is StepLine => line.body.kind === 'step';
const isAnswer = (line: TalkLine): line is TalkLine & { body: AnswerBody } => line.body.kind === 'answer';

/** When the work of a turn began: a message that waited for the turn before it was sent long before. */
function beginningOf({ turn, lines }: Pick<TalkGroup, 'turn' | 'lines'>, startedMs: readonly number[]): number | null {
  const told = msOf(turn?.startedAt ?? turn?.askedAt ?? lines.find(({ body }) => body.kind === 'person')?.saidAt ?? null);
  return told === null ? null : Math.min(told, ...startedMs);
}

/** What was done in a turn as its line of work draws it. `waitsSince`: when the question that is open was asked. */
export function workOfTurn({ lines, turn, isOpen }: Pick<TalkGroup, 'lines' | 'turn' | 'isOpen'>, { checks, isNewest, waitsSince }: { checks: ChecksOfTask | null; isNewest: boolean; waitsSince: string | null }): TurnWork {
  // A running step shows in its own row; once its turn is over nobody heard it end.
  const done = lines.filter(isStep).filter(({ body }) => !isOpen || body.state !== 'runs');
  const own = done.filter(({ body }) => body.step.helper === null);
  // The step that started a helper stands for what it did, unless that step is not here. The files it changed are the turn's.
  const steps = own.length > 0 ? done.filter(({ body: { step, state } }) => step.helper === null || (step.does === 'change' && state === 'done')) : done;
  const stateOf = new Map(steps.map(({ id, body }) => [id, body.state]));
  const answers = lines.filter(isAnswer).filter(({ body }) => body.helper === null);
  const answerTo = new Map(answers.flatMap((line) => (line.body.step !== null && stateOf.has(line.body.step) ? [[line.body.step, line] as const] : [])));
  const began = beginningOf({ lines, turn }, steps.flatMap(({ body }) => msOf(body.startedAt) ?? []));
  const seconds = (moment: string | null): number | null => (began === null || moment === null ? null : Math.max(0, (Date.parse(moment) - began) / 1000));

  const stopOf = (line: StepLine, isAnswered: boolean): Stop | null => {
    const { step, state } = line.body;
    if (state === 'refused') return isAnswered ? null : { is: 'refused', what: matterOf(step.does), about: null };
    return (checks && checkOf(line, checks)) ?? (state === 'failed' ? { is: 'failed', what: matterOf(step.does), about: step.does === 'run' ? step.command : null } : null);
  };
  const drawn = lines.flatMap((line): (WorkStep & { id: string })[] => {
    if (isStep(line) && stateOf.has(line.id)) {
      const { step, startedAt, endedAt } = line.body;
      const answer = answerTo.get(line.id);
      const at = seconds(startedAt);
      const to = seconds(endedAt ?? (answer && line.body.state === 'refused' ? answer.saidAt ?? startedAt : null));
      return [{ id: line.id, at, to: at !== null && to !== null ? Math.max(at, to) : to, does: DOES[step.does], files: step.files, asked: answer ? askedOf(answer.body, stateOf) : null, stop: stopOf(line, answer !== undefined) }];
    }
    if (isAnswer(line) && line.body.helper === null && (line.body.step === null || !lines.some(({ id }) => id === line.body.step))) {
      const at = seconds(line.saidAt);
      return [{ id: line.id, at, to: at, does: 'use', files: [], asked: askedOf(line.body, stateOf), stop: null }];
    }
    return [];
  });
  const lastStop = drawn.findLastIndex(({ stop }) => stop !== null);
  // Only the last stop of the newest turn can still be wrong now.
  const settled = drawn.map((step, place) => (step.stop?.is === 'check' && step.stop.outcome === 'failed' && step.stop.stillStands && !(isNewest && place === lastStop) ? { ...step, stop: { ...step.stop, stillStands: false } } : step));
  const waits = isOpen && waitsSince !== null ? (seconds(waitsSince) ?? 0) : null;
  const took = Math.max(0, ...settled.map(({ to }) => to ?? 0), isOpen ? 0 : (seconds(turn?.endedAt ?? null) ?? 0));
  return { steps: settled, took, waits, stops: new Map(settled.flatMap(({ id, stop }) => (stop ? [[id, stop] as const] : []))) };
}
