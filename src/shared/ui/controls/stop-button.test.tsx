import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { StopButton } from './stop-button';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('takes no press in the moment it appears', () => {
  const onStop = vi.fn();
  render(<StopButton label="Stop" testId="stop" onStop={onStop} />);
  fireEvent.click(screen.getByRole('button'));
  expect(onStop).not.toHaveBeenCalled();
  vi.advanceTimersByTime(600);
  fireEvent.click(screen.getByRole('button'));
  expect(onStop).toHaveBeenCalledOnce();
});
