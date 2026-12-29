import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import type { OpenTerminal } from '@/features/terminal';

import { WhileBlank } from './BeginningTask';

afterEach(cleanup);

it('stands over a terminal until a program writes a line in it, and does not come back', () => {
  const drawn = { lastRow: 0, tell: () => {} };
  const terminal = { grid: () => ({ lastRow: drawn.lastRow }), onGrid: (listener: () => void) => { drawn.tell = listener; return () => {}; } } as unknown as OpenTerminal;
  render(<WhileBlank terminal={terminal}>opens</WhileBlank>);
  act(() => drawn.tell());
  expect(screen.getByText('opens')).toBeInTheDocument();
  for (const lastRow of [4, 0]) {
    drawn.lastRow = lastRow;
    act(() => drawn.tell());
    expect(screen.queryByText('opens')).toBeNull();
  }
});
