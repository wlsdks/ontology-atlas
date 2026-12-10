import { describe, expect, it } from 'vitest';
import type { AgentSessionRow, AgentSessionState } from '../tauri-work-status';
import {
  QUIET_WATCH_MINUTES,
  STATE_SETTLE_MS,
  WAIT_ACT_MINUTES,
  jumpOrderOf,
  nextJumpAfter,
  quietInkOf,
  rememberSeenStates,
  waitAgesOf,
  waitInkOf,
  withUnwatched,
  type SeenState,
} from './wait-ages';

const MINUTE = 60_000;
const T0 = 1_000 * MINUTE;
const said = (pid: number, state: AgentSessionState): AgentSessionRow => ({ worktreeId: `w${pid}`, pid, state });
const startedAt = (starts: Record<number, number>) => (pid: number) => starts[pid] ?? null;
const seen = (state: AgentSessionState, sinceMs: number | null, patch: Partial<SeenState> = {}): SeenState => ({ state, sinceMs, sinceStart: false, before: null, ...patch });

/** Feeds reads in order and returns the memory after the last. */
function replay(reads: Array<[atMs: number, rows: AgentSessionRow[]]>, starts: Record<number, number> = {}) {
  let memory: ReadonlyMap<number, SeenState> = new Map();
  for (const [atMs, rows] of reads) memory = rememberSeenStates(memory, rows, atMs, startedAt(starts));
  return memory;
}

describe('wait inks', () => {
  it('reads a wait amber from its first second and in the act colour from 30 minutes', () => {
    expect(waitInkOf(0)).toBe('watch');
    expect(waitInkOf(WAIT_ACT_MINUTES - 1)).toBe('watch');
    expect(waitInkOf(WAIT_ACT_MINUTES)).toBe('act');
    expect(waitInkOf(600)).toBe('act');
  });

  it('reads a quiet subagent amber from 10 minutes and never in the act colour', () => {
    expect(quietInkOf(QUIET_WATCH_MINUTES - 1)).toBe('quiet');
    expect(quietInkOf(QUIET_WATCH_MINUTES)).toBe('watch');
    for (const minutes of [WAIT_ACT_MINUTES, 60, 24 * 60, 10_000]) expect(quietInkOf(minutes)).toBe('watch');
  });
});

describe('waitAgesOf', () => {
  it('counts a wait from the read that saw it, amber at that first read', () => {
    const memory = replay([[T0, [said(1, 'working')]], [T0 + 10_000, [said(1, 'waitingApproval')]]], { 1: T0 - 60 * MINUTE });
    const [age] = waitAgesOf(withUnwatched(memory, T0), T0 + 10_000);
    expect(age).toEqual({ pid: 1, minutes: 0, about: false });
    expect(waitInkOf(age.minutes)).toBe('watch');
    expect(waitInkOf(waitAgesOf(withUnwatched(memory, T0), T0 + 10_000 + 30 * MINUTE)[0].minutes)).toBe('act');
  });

  it('counts a wait first seen under way from that first read, never from the session start, and reads it "about"', () => {
    const memory = replay(
      [
        [T0 - 30 * MINUTE, [said(2, 'working')]],
        [T0 - 25 * MINUTE, [said(2, 'waitingApproval')]],
        [T0, [said(2, 'waitingApproval'), said(1, 'waitingAnswer')]],
      ],
      { 1: T0 - 45 * MINUTE, 2: T0 - 60 * MINUTE },
    );
    const ages = waitAgesOf(withUnwatched(memory, T0 - 30 * MINUTE), T0);
    expect(ages).toEqual([
      { pid: 2, minutes: 25, about: false },
      { pid: 1, minutes: 0, about: true },
    ]);
    expect(waitInkOf(ages[1].minutes)).toBe('watch');
    expect(jumpOrderOf(memory, T0, new Set())).toEqual([2, 1]);
  });

  it('keeps the age across a span it did not watch, marks it "about", and turns it red on the same figure', () => {
    const memory = replay([[T0, [said(1, 'working')]], [T0 + 10_000, [said(1, 'waitingApproval')]]]);
    const returnedMs = T0 + 10_000 + 31 * MINUTE;
    const afterReturn = replay([[T0, [said(1, 'working')]], [T0 + 10_000, [said(1, 'waitingApproval')]], [returnedMs, [said(1, 'waitingApproval')]]]);
    expect(afterReturn).toEqual(memory);
    const [age] = waitAgesOf(withUnwatched(afterReturn, returnedMs), returnedMs);
    expect(age).toEqual({ pid: 1, minutes: 31, about: true });
    expect(waitInkOf(age.minutes)).toBe('act');
  });

  it('reads a wait that began while unwatched, first seen on return, as "about"', () => {
    const returnedMs = T0 + 31 * MINUTE;
    const memory = replay([[T0, [said(1, 'working')]], [returnedMs, [said(1, 'waitingApproval')]]]);
    expect(waitAgesOf(withUnwatched(memory, returnedMs), returnedMs)).toEqual([{ pid: 1, minutes: 0, about: true }]);
    expect(waitAgesOf(withUnwatched(memory, T0), returnedMs)).toEqual([{ pid: 1, minutes: 0, about: false }]);
  });

  it('puts the longest wait first and a wait under 5 s after the settled ones', () => {
    const memory = new Map<number, SeenState>([
      [1, seen('waitingApproval', T0 - 2 * MINUTE)],
      [2, seen('waitingAnswer', T0 - 9 * MINUTE)],
      [3, seen('waitingApproval', T0 - 1_000, { before: seen('working', T0 - 40_000) })],
      [4, seen('waitingAnswer', T0 - 30_000, { before: seen('working', T0 - 90_000) })],
      [5, seen('working', T0 - 9 * MINUTE)],
    ]);
    expect(waitAgesOf(withUnwatched(memory, null), T0).map(age => age.pid)).toEqual([2, 1, 4, 3]);
  });
});

describe('rememberSeenStates', () => {
  it('restores the state before when a change goes back within 5 s, its age untouched', () => {
    const memory = replay([
      [T0, [said(1, 'working')]],
      [T0 + 10_000, [said(1, 'waitingApproval')]],
      [T0 + 20 * MINUTE, [said(1, 'working')]],
      [T0 + 20 * MINUTE + STATE_SETTLE_MS - 1_000, [said(1, 'waitingApproval')]],
    ]);
    expect(memory.get(1)).toEqual(seen('waitingApproval', T0 + 10_000));
  });

  it('takes a change back after 5 s as a new state', () => {
    const memory = replay([
      [T0, [said(1, 'working')]],
      [T0 + 10_000, [said(1, 'waitingApproval')]],
      [T0 + 20 * MINUTE, [said(1, 'working')]],
      [T0 + 20 * MINUTE + STATE_SETTLE_MS, [said(1, 'waitingApproval')]],
    ]);
    expect(memory.get(1)).toMatchObject({ state: 'waitingApproval', sinceMs: T0 + 20 * MINUTE + STATE_SETTLE_MS });
  });

  it('learns a first-seen start once the session is known, and drops a pid no longer listed', () => {
    let memory = rememberSeenStates(new Map(), [said(1, 'working'), said(2, 'replied')], T0, () => null);
    memory = rememberSeenStates(memory, [said(1, 'working'), said(2, 'replied')], T0 + 10_000, startedAt({ 1: T0 - MINUTE }));
    expect(memory.get(1)).toMatchObject({ sinceMs: T0 - MINUTE, sinceStart: true });
    const same = rememberSeenStates(memory, [said(1, 'working'), said(2, 'replied')], T0 + 20_000, startedAt({ 1: T0 - MINUTE }));
    expect(same).toBe(memory);
    expect([...rememberSeenStates(memory, [said(1, 'working')], T0 + 30_000, () => null).keys()]).toEqual([1]);
  });
});

describe('jumpOrderOf', () => {
  const memory = new Map<number, SeenState>([
    [1, seen('waitingApproval', T0 - 2 * MINUTE)],
    [2, seen('waitingAnswer', T0 - 40 * MINUTE)],
    [3, seen('failed', T0 - MINUTE)],
    [4, seen('failed', T0 - 5 * MINUTE)],
    [5, seen('failed', T0 - 9 * MINUTE)],
    [6, seen('working', T0 - 60 * MINUTE)],
  ]);

  it('visits failed sessions not yet opened first, longest failed first, then the longest wait', () => {
    expect(jumpOrderOf(memory, T0, new Set([5]))).toEqual([4, 3, 2, 1]);
  });

  it('keeps a change under 5 s in its old place and puts a new wait under 5 s last', () => {
    const young = new Map(memory);
    young.set(2, seen('working', T0 - 2_000, { before: seen('waitingAnswer', T0 - 40 * MINUTE) }));
    young.set(7, seen('waitingApproval', T0 - 1_000, { before: seen('working', T0 - 30 * MINUTE) }));
    young.set(8, seen('waitingApproval', T0 - 70 * MINUTE, { sinceStart: true }));
    expect(jumpOrderOf(young, T0, new Set([3, 4, 5]))).toEqual([8, 2, 1, 7]);
    expect(jumpOrderOf(young, T0 + STATE_SETTLE_MS, new Set([3, 4, 5]))).toEqual([8, 1, 7]);
  });

  it('opens the next wait each press, and none past the last', () => {
    const order = [4, 2, 1];
    expect(nextJumpAfter(order, null)).toBe(4);
    expect(nextJumpAfter(order, 4)).toBe(2);
    expect(nextJumpAfter(order, 1)).toBeNull();
    expect(nextJumpAfter(order, 9)).toBe(4);
    expect(nextJumpAfter([], null)).toBeNull();
  });
});
