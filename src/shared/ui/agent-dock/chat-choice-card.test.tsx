import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { ChatChoice } from './chat-choice-card';

it('a choice answers a press of its own and the keyboard, never the second press of a double click', () => {
  const onChoose = vi.fn();
  render(<ChatChoice glyph={null} label="Check the whole map" onChoose={onChoose} />);
  const choice = screen.getByRole('button', { name: 'Check the whole map' });
  fireEvent.click(choice, { detail: 2 });
  expect(onChoose).not.toHaveBeenCalled();
  fireEvent.click(choice, { detail: 1 });
  fireEvent.click(choice, { detail: 0 });
  expect(onChoose).toHaveBeenCalledTimes(2);
});
