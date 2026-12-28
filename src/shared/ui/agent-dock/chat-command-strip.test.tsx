import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { ChatCommandStrip } from './chat-command-strip';

const ran = { label: 'Run a command', command: 'cd web pnpm test', whole: 'cd web\npnpm test', took: null, outcome: 'done', outcomeTestId: 'how', isRunning: false, isBroken: false, isQuiet: true };

it('shows a command on one line, and all its lines after a press', () => {
  render(<ChatCommandStrip {...ran} took="12s" />);
  const strip = screen.getByRole('button');
  expect(strip).toHaveTextContent('cd web pnpm test12s');
  fireEvent.click(strip);
  expect(strip).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByTestId('talk-tool-target').textContent).toBe('cd web\npnpm test');
});

it('says how it ended only where that is news', () => {
  const { rerender } = render(<ChatCommandStrip {...ran} />);
  expect(screen.getByTestId('how')).toHaveClass('sr-only');
  rerender(<ChatCommandStrip {...ran} outcome="failed" isBroken isQuiet={false} />);
  expect(screen.getByTestId('how')).not.toHaveClass('sr-only');
});
