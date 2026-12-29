import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { whenLineAwaited, whenPromptStands } from './prompt-stands';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function shell() {
  const active = { cursorX: 0 };
  let written = () => {};
  return {
    terminal: { buffer: { active }, onWriteParsed: (listener: () => void) => ((written = listener), { dispose: () => (written = () => {}) }) } as unknown as Parameters<typeof whenPromptStands>[0],
    writes(cursorX: number) {
      active.cursorX = cursorX;
      written();
    },
  };
}

it('waits for the whole prompt, so that no line is typed into a shell that still starts', () => {
  const { terminal, writes } = shell();
  const stands = vi.fn();
  whenPromptStands(terminal, stands);
  writes(0);
  vi.advanceTimersByTime(1000);
  writes(12);
  vi.advanceTimersByTime(100);
  writes(20);
  vi.advanceTimersByTime(100);
  expect(stands).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20);
  writes(30);
  vi.advanceTimersByTime(10_000);
  expect(stands).toHaveBeenCalledExactlyOnceWith(true);
});

it('gives up on a prompt it cannot see, and says nothing once it was let go', () => {
  const stands = vi.fn();
  whenPromptStands(shell().terminal, stands);
  whenPromptStands(shell().terminal, stands).dispose();
  vi.advanceTimersByTime(5000);
  expect(stands).toHaveBeenCalledExactlyOnceWith(false);
});

it('takes a question of a startup file for no prompt, and asks the look only where the system does not say', async () => {
  const asks = shell();
  let answer: boolean | null = false;
  const awaited = vi.fn();
  whenLineAwaited(asks.terminal, async () => answer, awaited);
  asks.writes(30);
  await vi.advanceTimersByTimeAsync(5000);
  expect(awaited).not.toHaveBeenCalled();
  answer = true;
  await vi.advanceTimersByTimeAsync(100);
  expect(awaited).toHaveBeenCalledExactlyOnceWith(true);

  const never = vi.fn();
  whenLineAwaited(shell().terminal, async () => false, never);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(never).toHaveBeenCalledExactlyOnceWith(false);

  const untold = shell();
  const seen = vi.fn();
  whenLineAwaited(untold.terminal, async () => null, seen);
  await vi.advanceTimersByTimeAsync(0);
  untold.writes(12);
  await vi.advanceTimersByTimeAsync(200);
  expect(seen).toHaveBeenCalledExactlyOnceWith(true);
});
