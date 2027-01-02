import { describe, expect, it } from 'vitest';

import type { AgentSessionRow } from '@/shared/contract/work-status';
import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';

import { NONE_SEEN } from './activity/seen-commands';
import { areStepsTold, stepsOfTicket } from './steps-of-ticket';

const step = (seq: number, startedAtMs: number) => ({ seq, tool: 'Bash', line: { words: ['ls'], description: null, scriptLines: null, kind: null }, startedAtMs, endedAtMs: null, failed: false, behind: null, endIsProof: false });
const hand = (pid: number, subagent: number | null, ...steps: ReturnType<typeof step>[]) => [`${pid}:${subagent ?? 0}`, { pid, subagent, knownSinceMs: 0, steps }] as const;
const run = (number: number, worktreeId: string | null) => ({ type: 'implementer', model: null, worktreeId, startedAtMs: 0, lastRecordAtMs: 0, toolUses: [], number });
const row = (pid: number, worktreeId: string, ...running: ReturnType<typeof run>[]): AgentSessionRow => ({ pid, worktreeId, state: 'working', subagents: { status: 'read', running, unknown: 0 } });

describe('stepsOfTicket', () => {
  const hands: HeldHands = new Map([hand(1, null, step(0, 10), step(1, 30)), hand(1, 1, step(0, 20)), hand(1, 2, step(0, 25)), hand(2, null, step(0, 40)), hand(2, 1, step(0, 50))]);
  const rows = [row(1, 'pay', run(1, null), run(2, 'elsewhere')), row(2, 'main', run(1, 'pay'))];

  it('takes the hands that work in the worktree, the newest step first, and no other', () => {
    expect(stepsOfTicket('pay', rows, hands, NONE_SEEN).map(({ key, isOfSubagent }) => [key, isOfSubagent])).toEqual([['2:1:0', true], ['1:0:1', false], ['1:1:0', true], ['1:0:0', false]]);
  });

  it('has none where nobody is seen in the worktree, or Git lists it no more', () => {
    expect(stepsOfTicket('gone', rows, hands, NONE_SEEN)).toEqual([]);
    expect(stepsOfTicket(null, rows, hands, NONE_SEEN)).toEqual([]);
  });
});

describe('areStepsTold', () => {
  const READ = { sessions: false, trail: false };
  const quiet: AgentSessionRow = { ...row(3, 'pay'), steps: { recent: [], background: [], question: null, contextTokens: null } };

  it('tells an agent that does nothing from one that cannot be read, and from a read that goes on', () => {
    expect(areStepsTold('pay', [quiet], new Map(), READ)).toBe('told');
    expect(areStepsTold('pay', [row(3, 'pay')], new Map(), READ)).toBe('not-told');
    expect(areStepsTold('pay', [row(3, 'main')], new Map(), READ)).toBe('not-told');
    expect(areStepsTold('pay', [quiet], new Map(), { sessions: false, trail: true })).toBe('not-read-yet');
    expect(areStepsTold('pay', [], new Map(), { sessions: true, trail: true })).toBe('not-read-yet');
  });
});
