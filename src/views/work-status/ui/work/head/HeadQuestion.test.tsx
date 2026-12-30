import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '@/messages/en.json';

import { HeadQuestion } from './HeadQuestion';

it('goes at a press elsewhere, which keeps the keyboard, and stays at a press on itself', () => {
  const onAway = vi.fn();
  const onStay = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <button type="button">Elsewhere</button>
      <HeadQuestion testId="ask" className="" yes="Close" onYes={vi.fn()} onStay={onStay} onAway={onAway}>Close it?</HeadQuestion>
    </IntlProvider>,
  );
  fireEvent.pointerDown(screen.getByText('Close it?'));
  expect(onAway).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByText('Elsewhere'));
  expect(onAway).toHaveBeenCalledOnce();
  expect(onStay).not.toHaveBeenCalled();
});
