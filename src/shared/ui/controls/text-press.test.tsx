import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { TextPress } from './text-press';

it('keeps the focus and ignores presses while it does what it was asked', () => {
  const press = vi.fn();
  const { rerender } = render(<TextPress onClick={press}>Check</TextPress>);
  const button = screen.getByRole('button');
  button.focus();
  fireEvent.click(button);
  rerender(<TextPress busy disabled onClick={press}>Checking</TextPress>);
  fireEvent.click(button);
  expect(press).toHaveBeenCalledOnce();
  // WebKit takes the focus from a disabled button; jsdom and Chromium do not.
  expect(button).toBeEnabled();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-busy', 'true');
});
