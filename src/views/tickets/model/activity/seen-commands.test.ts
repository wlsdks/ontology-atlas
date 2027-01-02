import { describe, expect, it } from 'vitest';

import type { AgentSessionRow, AgentStep } from '@/shared/contract/work-status';
import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';

import { commandKeyOf, NONE_SEEN, seenAfter } from './seen-commands';

const trailed = (startedAtMs: number) => ({ seq: startedAtMs, tool: 'Bash', line: { words: ['pnpm', 'test'], description: null, scriptLines: null, kind: 'test' as const }, startedAtMs, endedAtMs: startedAtMs + 20, failed: false, behind: null, endIsProof: false });
const told = (startedAtMs: number, full: string | null): AgentStep => ({ ...trailed(startedAtMs), line: { ...trailed(startedAtMs).line, full } });
const row = (recent: AgentStep[], background: AgentStep[] = []): AgentSessionRow => ({ pid: 7, worktreeId: 'pay', state: 'working', steps: { recent, background, question: null, contextTokens: null } });
const trail = (...startsMs: number[]): HeldHands => new Map([['7:0', { pid: 7, subagent: null, knownSinceMs: 0, steps: startsMs.map(trailed) }]]);
const at = (startedAtMs: number) => commandKeyOf('7:0', trailed(startedAtMs));

describe('seenAfter', () => {
  it('keeps the whole command of a step that a row tells no more, for as long as the trail has it', () => {
    const first = seenAfter(NONE_SEEN, [row([told(1, 'pnpm test | tail')])], trail(1));
    const later = seenAfter(first, [row([told(2, 'pnpm test')])], trail(1, 2));
    expect(later.get(at(1))?.command).toBe('pnpm test | tail');
    expect(seenAfter(later, [row([told(2, 'pnpm test')])], trail(2)).has(at(1))).toBe(false);
    expect(seenAfter(later, [], new Map()).size, 'the page forgot its steps').toBe(0);
  });

  it('keeps one the trail is still to bring', () => {
    const first = seenAfter(NONE_SEEN, [row([told(5, 'pnpm test')])], trail(1));
    expect(seenAfter(first, [row([])], trail(1)).has(at(5))).toBe(true);
  });

  it('gives no command to one that may have been cut, or to two that cannot be told apart', () => {
    expect(seenAfter(NONE_SEEN, [row([told(1, 'x'.repeat(4_096))])], trail(1)).get(at(1))?.command).toBeNull();
    expect(seenAfter(NONE_SEEN, [row([told(1, 'pnpm test'), told(1, 'pnpm test | tail')])], trail(1)).get(at(1))?.command).toBeNull();
  });

  it('remembers that a command went to the background once it is told of no more', () => {
    const step = told(1, 'pnpm test');
    const running = seenAfter(NONE_SEEN, [row([step], [step])], trail(1));
    expect(running.get(at(1))?.place).toBe('behind');
    const over = seenAfter(running, [row([step])], trail(1));
    expect(over.get(at(1))?.place).toBe('left-behind');
    expect(seenAfter(over, [row([step])], trail(1))).toBe(over);
  });
});
