import { describe, expect, it } from 'vitest';

import type { StepTrailHand, StepTrailRead, TrailStep } from '../tauri-work-status';
import { handKeyOf, heldAfter, TRAIL_WINDOW_MS, type HeldHands } from './step-trail';

const NOW = 1_766_400_000_000;
const NONE: HeldHands = new Map();

const step = (seq: number, endedAtMs: number | null = NOW, tool = 'Read'): TrailStep => ({
  seq, tool, line: { words: ['src/a.ts'], description: null, scriptLines: null, kind: null },
  startedAtMs: NOW - 1000, endedAtMs, failed: false, behind: null, endIsProof: false,
});
const hand = (pid: number, subagent: number | null, steps: TrailStep[], more: Partial<StepTrailHand> = {}): StepTrailHand => ({
  pid, subagent, knownSinceMs: NOW - 60_000, firstSeq: Math.min(0, ...steps.map(({ seq }) => seq)), steps, ...more,
});
const answer = (hands: StepTrailHand[], more: Partial<StepTrailRead> = {}): StepTrailRead => ({ serial: 1, whole: false, hands, gone: [], ...more });
const seqs = (held: HeldHands, key: string) => held.get(key)?.steps.map(({ seq }) => seq);

describe('heldAfter', () => {
  const held = heldAfter(NONE, answer([hand(41, null, [step(0), step(1, null)]), hand(41, 1, [step(0)])], { whole: true }), NOW);

  it('puts a changed step in place of the one held, a new one after and one read back before', () => {
    const next = heldAfter(held, answer([hand(41, null, [step(-1), step(1, NOW, 'Edit'), step(2)], { knownSinceMs: 5 })]), NOW);
    expect(seqs(next, '41:0')).toEqual([-1, 0, 1, 2]);
    expect(next.get('41:0')?.steps[2]).toMatchObject({ tool: 'Edit', endedAtMs: NOW });
    expect(next.get('41:0')?.knownSinceMs).toBe(5);
    expect(next.get('41:1')).toBe(held.get('41:1'));
  });

  it('drops the steps Rust no longer keeps, and a hand that left', () => {
    const next = heldAfter(held, answer([hand(41, null, [step(2)], { firstSeq: 1 })], { gone: [{ pid: 41, subagent: 1 }] }), NOW);
    expect(seqs(next, '41:0')).toEqual([1, 2]);
    expect([...next.keys()]).toEqual(['41:0']);
  });

  it('takes a hand both gone and answered anew, so a step lost between others does not stay running', () => {
    const next = heldAfter(held, answer([hand(41, null, [step(0), step(9)])], { gone: [{ pid: 41, subagent: null }] }), NOW);
    expect(seqs(next, '41:0')).toEqual([0, 9]);
  });

  it('replaces everything held by a whole answer', () => {
    expect([...heldAfter(held, answer([hand(42, null, [])], { whole: true }), NOW).keys()]).toEqual(['42:0']);
  });

  it('drops a step 15 minutes after it ended with nothing new said, and keeps one still running', () => {
    expect(heldAfter(held, answer([]), NOW + TRAIL_WINDOW_MS)).toBe(held);
    const later = heldAfter(held, answer([]), NOW + TRAIL_WINDOW_MS + 1);
    expect(seqs(later, '41:0')).toEqual([1]);
    expect(seqs(later, '41:1')).toEqual([]);
  });

  it('keeps the same map when an answer changes nothing', () => {
    expect(heldAfter(held, answer([]), NOW)).toBe(held);
    expect(heldAfter(NONE, answer([], { whole: true }), NOW)).toBe(NONE);
  });
});

it('keys a session as 0 beside its subagents, numbered from 1', () => {
  expect([handKeyOf({ pid: 41, subagent: null }), handKeyOf({ pid: 41, subagent: 1 })]).toEqual(['41:0', '41:1']);
});
