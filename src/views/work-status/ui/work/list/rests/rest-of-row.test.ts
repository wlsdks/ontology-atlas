import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { ListRow } from '@/widgets/work-monitor';
import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { early, endOf } from '../../came/came.fixture';
import { rowCameOf } from '../../came/what-came';
import { restOfRow, type RowFacts } from './rest-of-row';

const AT = Date.parse('2026-12-26T10:00:00.000Z');
const gone = { ...startedTask, terminals: [] };
const facts = (patch: Partial<RowFacts> = {}): RowFacts => ({ task: gone, session: null, spell: { doing: 'rests', isReopened: false }, stands: null, came: null, end: undefined, seenGoneAtMs: null, isBusy: false, ...patch });
const ended = (...of: Parameters<typeof endOf>) => ({ end: endOf(...of), came: rowCameOf(endOf(...of), true) });
const session = (state: 'finished' | 'working' | 'failed') => ({ ...sessionOf(1, { state }), group: 'idle' }) as ListRow;

it('rests once its agent is gone or idle, and not while anything runs or asks in it', () => {
  expect(restOfRow(facts(ended()))).toEqual({ endedAtMs: AT, isUnread: true, failed: false, wentWrong: false });
  expect(restOfRow(facts({ task: startedTask, session: session('finished') }))?.isUnread).toBe(true);
  expect(restOfRow(facts({ task: startedTask, session: session('working') }))).toBeNull();
  expect(restOfRow(facts({ ...ended(), isBusy: true }))).toBeNull();
});

it('takes the time of the last turn, also of one behind a report, else when the agent was seen gone', () => {
  expect(restOfRow(facts(ended({ since: 'went-on', lastEnded: { how: { kind: 'at-rest', stillRuns: 'nothing' }, at: '2026-12-26T10:05:00.000Z' } })))?.endedAtMs).toBe(AT + 300_000);
  expect(restOfRow(facts({ stands: { is: 'done', atMs: 7 }, seenGoneAtMs: 9 }))?.endedAtMs).toBe(7);
  expect([restOfRow(facts({ seenGoneAtMs: 9 }))?.endedAtMs, restOfRow(facts())?.endedAtMs]).toEqual([9, null]);
});

it('stays a failure after somebody looked at it, also while its agent is still there', () => {
  const failed = { how: early('failed'), settled: 'read' } as const;
  expect(restOfRow(facts(ended(failed)))).toMatchObject({ failed: true, wentWrong: false });
  expect(restOfRow(facts({ task: startedTask, session: session('finished'), end: endOf(failed), came: rowCameOf(endOf(failed), false) }))).toMatchObject({ failed: true, wentWrong: false });
  expect(restOfRow(facts(ended({ settled: 'read' })))?.failed).toBe(false);
});

it('went wrong where it failed, was cut off or never began, until somebody looked', () => {
  const wentWrong = (patch: Partial<RowFacts>) => restOfRow(facts(patch))?.wentWrong;
  for (const why of ['failed', 'agent-left', 'not-heard'] as const) {
    expect(wentWrong(ended({ how: early(why) })), why).toBe(true);
    expect(wentWrong(ended({ how: early(why), settled: 'read' })), `${why}, read`).toBe(false);
  }
  expect(wentWrong(ended({ how: early('by-the-person') })), 'the person ended it').toBe(false);
  expect(wentWrong({ task: { ...gone, fromEarlierRun: 'noAgentOpened' } })).toBe(true);
});
