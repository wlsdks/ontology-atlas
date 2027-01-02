import { expect, it } from 'vitest';

import type { AnswerGiven, CheckRun, LineBody, StepState, TalkTurn } from '@/shared/contract/task-asks';
import { askedOf, changed, did, lineOf, momentAt, ran, readOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import type { Stop } from './line-of-work';
import { createTalkGroups } from './talk-rows';
import { workOfTurn, type ChecksOfTask } from './work-of-turn';

const ENDED: Partial<TalkTurn> = { endedAt: momentAt(90), ended: { kind: 'whole' } };
interface Seen { checks?: ChecksOfTask | null; isNewest?: boolean; waitsSince?: string | null }
const workOf = (bodies: readonly LineBody[], turn: Partial<TalkTurn> = ENDED, { checks = null, isNewest = true, waitsSince = null }: Seen = {}) => {
  const [group] = createTalkGroups()({ lines: bodies.map((body, at) => lineOf(`l${at}`, body)), turns: [turnOf('one', turn)] });
  return workOfTurn(group!, { checks, isNewest, waitsSince });
};
const stopsOf = (...of: Parameters<typeof workOf>) => workOf(...of).steps.map(({ stop }) => stop);

const runOf = (command: string, began: number, outcome: CheckRun['outcome'], kind: CheckRun['kind'] = 'test'): CheckRun => ({ kind, command, outcome, editsFirst: false, beganAt: momentAt(began), endedAt: momentAt(began + 5) });
const seen = (runs: CheckRun[], stands = (run: CheckRun): string => run.outcome.kind): ChecksOfTask => ({ runs, rows: runs.map((run) => ({ stands: stands(run), run })) });
const check = (outcome: Extract<Stop, { is: 'check' }>['outcome'], tests: number | null, stillStands: boolean): Stop => ({ is: 'check', kind: 'test', outcome, tests, stillStands });
const answer = (given: AnswerGiven, step: string | null, command = 'rm -rf x'): LineBody => ({ kind: 'answer', step, helper: null, asked: { kind: 'leave', step: (ran(command) as Extract<LineBody, { kind: 'step' }>).step }, answer: given });

it('counts from the beginning of the turn and leaves out the time its message waited for it', () => {
  const { steps, took } = workOf([ran('ls', 'done', 20, 22)], { ...ENDED, askedAt: momentAt(-600), startedAt: momentAt(10) });
  expect([steps[0]!.at, steps[0]!.to, took]).toEqual([10, 12, 80]);
});

it('ends at the last step while the turn goes on, without the one that runs', () => {
  expect(workOf([ran('ls', 'done', 1, 4), ran('pnpm test', 'runs', 5)], {})).toMatchObject({ steps: [{ at: 1, to: 4 }], took: 4, waits: null });
  expect(workOf([ran('ls', 'done', 1, 4)], {}, { waitsSince: momentAt(9) }).waits).toBe(9);
});

it('leaves a helper to the step that started it', () => {
  const ofHelper = did({ command: 'ls', helper: { id: 'h', name: null } });
  expect(workOf([did({ tool: 'Agent', does: 'agent' }), ofHelper, ofHelper]).steps.map(({ does }) => does)).toEqual(['use']);
  expect(workOf([ofHelper, ofHelper]).steps).toHaveLength(2);
  const changes = did({ does: 'change', files: ['src/a.ts'], helper: { id: 'h', name: null } });
  expect(workOf([did({ tool: 'Agent', does: 'agent' }), ofHelper, changes]).steps, 'but the files it changed are those of the turn').toMatchObject([{ does: 'use' }, { does: 'edit', files: ['src/a.ts'] }]);
});

it('knows a check by when it began, with its outcome and whether that still holds', () => {
  const runs = seen([runOf('pnpm test cart', 0, { kind: 'passed', tests: 24 })]);
  expect(stopsOf([ran('pnpm test cart')], ENDED, { checks: runs })).toEqual([check('passed', 24, true)]);
  expect(stopsOf([ran('pnpm test cart')], ENDED, { checks: seen([...runs.runs], () => 'outdated') })).toEqual([check('passed', 24, false)]);
  expect(stopsOf([ran('pnpm test cart')]), 'nobody saw the checks').toEqual([null]);
});

it('knows a check of a turn that still runs as soon as it is told', () => {
  const checks = seen([runOf('pnpm test cart', 0, { kind: 'failed', tests: 1 })]);
  const { stops } = workOf([ran('pnpm test cart', 'failed')], {}, { checks });
  expect(stops.get('l0')).toEqual(check('failed', 1, true));
});

it('knows an earlier run of the same command as a check, and says of it no more than its step does', () => {
  const checks = seen([runOf('pnpm test cart', 60, { kind: 'passed', tests: 24 })]);
  const earlier = (state: StepState) => stopsOf([ran('pnpm  test\ncart', state, 5, 9)], ENDED, { checks })[0];
  expect([earlier('failed'), earlier('done')]).toEqual([check('failed', null, false), check('not-known', null, false)]);
});

it('knows a check again after Atlas was closed, where the file of the program tells only when it ended', () => {
  const checks = seen([runOf('pnpm test cart', 60, { kind: 'passed', tests: 24 })]);
  const readAgain = (state: StepState, at: number) => stopsOf([ran('pnpm test cart', state, at, at)], ENDED, { checks })[0];
  expect([readAgain('done', 66), readAgain('failed', 66), readAgain('done', 40)]).toEqual([check('passed', 24, true), { is: 'failed', what: 'command', about: 'pnpm test cart' }, check('not-known', null, false)]);
});

it('says that a command failed whose tests passed before the rest of it did not', () => {
  const command = 'pnpm test && git push';
  const checks = seen([runOf(command, 0, { kind: 'passed', tests: 24 })]);
  expect(stopsOf([ran(command, 'failed')], ENDED, { checks })).toEqual([{ is: 'failed', what: 'command', about: command }]);
});

it('gives a check only to its own command, also where that is kept cut or with a secret hidden', () => {
  const given = (command: string, kept: string) => stopsOf([ran(command)], ENDED, { checks: seen([runOf(kept, 0, { kind: 'passed', tests: 24 })]) })[0];
  expect([given('ls', 'pnpm test'), given('pnpm test cart', 'pnpm test')]).toEqual([null, null]);
  expect([given('KEY=abc pnpm test', 'KEY=•••• pnpm test'), given('pnpm test cart and more', 'pnpm test cart…')]).toEqual([check('passed', 24, true), check('passed', 24, true)]);
});

it('says the worst of a command that ran several checks', () => {
  const checks = seen([runOf('pnpm test && pnpm lint', 0, { kind: 'passed', tests: 24 }), runOf('pnpm test && pnpm lint', 0, { kind: 'failed', tests: null }, 'lint')]);
  expect(stopsOf([ran('pnpm test && pnpm lint')], ENDED, { checks })).toEqual([{ ...check('failed', null, true), kind: 'lint' }]);
});

it('calls a failure one that still stands only as the last stop of the newest turn', () => {
  const checks = seen([runOf('pnpm test', 0, { kind: 'failed', tests: 1 })]);
  const holds = (bodies: LineBody[], isNewest = true) => (stopsOf(bodies, ENDED, { checks, isNewest })[0] as Extract<Stop, { is: 'check' }>).stillStands;
  const failed = ran('pnpm test', 'failed');
  expect([holds([failed]), holds([failed], false), holds([failed, ran('ls', 'failed', 20, 21)]), holds([failed, readOf('a.ts')])]).toEqual([true, false, false, true]);
});

it.each<[AnswerGiven, StepState, string]>([
  [{ kind: 'allowed' }, 'done', 'allowed'],
  [{ kind: 'refused', reason: '' }, 'refused', 'denied'],
  [{ kind: 'elsewhere' }, 'done', 'there'],
  [{ kind: 'unknown' }, 'done', 'unknown'],
])('tells what became of a question: %o', (given, state, became) => {
  const { steps } = workOf([ran('rm -rf x', state, 5, 9), answer(given, 'l0')]);
  expect(steps).toMatchObject([{ at: 5, to: 9, asked: { answer: became, what: 'command' }, stop: null }]);
});

it('keeps a question whose step nobody heard, and the failure of one that was allowed', () => {
  expect(workOf([changed('a.ts', 1, 1), answer({ kind: 'allowed' }, null)]).steps.map(({ asked }) => asked?.answer)).toEqual([undefined, 'allowed']);
  expect(workOf([ran('rm -rf x', 'failed'), answer({ kind: 'allowed' }, 'l0')]).steps).toMatchObject([{ asked: { answer: 'allowed' }, stop: { is: 'failed', what: 'command', about: 'rm -rf x' } }]);
});

it('tells a step that was held back without a question from one that failed', () => {
  expect(stopsOf([askedOf('Go'), did({ tool: 'Write', does: 'change', files: ['a.ts'] }, 'refused')])).toEqual([{ is: 'refused', what: 'change', about: null }]);
});
