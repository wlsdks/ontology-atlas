import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';

import { ChatStepOpens } from './chat-step-opens';
import { newWordsOf } from './step-lines';

const ran = { label: 'Run', target: 'pnpm test', title: 'pnpm test', targetKind: 'query' as const, outcome: 'done', outcomeTestId: 'how', isRunning: false, isBroken: false, isQuiet: true };

it('opens under its row, and closes again', () => {
  function Step() {
    const [isOpen, setIsOpen] = useState(false);
    return <ChatStepOpens {...ran} isOpen={isOpen} onOpenChange={setIsOpen}>12 passed</ChatStepOpens>;
  }
  render(<Step />);
  expect(screen.queryByText('12 passed')).toBeNull();
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  expect(screen.getByText('12 passed')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { expanded: true }));
  expect(screen.queryByText('12 passed')).toBeNull();
});

it('says how it ended only where that is news', () => {
  const { rerender } = render(<ChatStepOpens {...ran} isOpen={false} onOpenChange={() => {}} />);
  expect(screen.getByTestId('how')).toHaveClass('sr-only');
  rerender(<ChatStepOpens {...ran} isOpen={false} onOpenChange={() => {}} outcome="failed" isBroken isQuiet={false} />);
  expect(screen.getByTestId('how')).not.toHaveClass('sr-only');
});

it.each([
  ['on macOS and Linux, and more', 'on macOS, Linux and Windows, and more', ', Linux and Windows'],
  ['const a = 1', 'const a = 14', '14'],
  ['entirely old', 'something new here', null],
])('marks what a line gained: %s', (before, now, gained) => {
  expect(newWordsOf(before, now).find(({ marked }) => marked)?.text ?? null).toBe(gained);
});
