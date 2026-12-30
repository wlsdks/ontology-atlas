import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { FeedCard } from './AreaParts';
import type { FeedEvent } from './Feed';

it('gives an event that says nothing under its name the height of one line, and ends the card under it', () => {
  const event = (key: string, detail?: FeedEvent['detail']): FeedEvent => ({ key, time: '16:19', mark: null, title: key, detail });
  const { rerender } = render(<FeedCard testId="card" label="Lately" events={[event('high')]} />);
  const most = () => screen.getByTestId('card').parentElement!.style.maxHeight;
  expect(most()).toBe('48px');
  expect(screen.getByTestId('computer-event')).toHaveClass('h-9', 'flex-none');
  rerender(<FeedCard testId="card" label="Lately" events={[event('high'), event('commit', { text: 'fix', face: 'words' })]} />);
  expect(most()).toBe('124px');
});
