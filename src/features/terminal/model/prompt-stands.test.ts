import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { whenPromptStands } from './prompt-stands';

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
  expect(stands).toHaveBeenCalledOnce();
});

it('gives up on a prompt it cannot see, and says nothing once it was let go', () => {
  const stands = vi.fn();
  whenPromptStands(shell().terminal, stands);
  whenPromptStands(shell().terminal, stands).dispose();
  vi.advanceTimersByTime(5000);
  expect(stands).toHaveBeenCalledOnce();
});
