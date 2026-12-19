import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { WorkStatusReads } from './WorkStatusReads';

it.each([
  ['the button', { kind: 'on', now: null }, 'work-status-reads-open'],
  ['the words beside it', { kind: 'off' }, 'work-status-session-list'],
] as const)('hands the keyboard back to %s when Escape closes the panel it opened', (_name, line, openerId) => {
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <WorkStatusReads line={line} choices={{ names: true, pulse: true, load: true }} />
    </IntlProvider>,
  );
  const opener = screen.getByTestId(openerId);
  act(() => opener.focus());
  fireEvent.click(opener);
  const control = screen.getByTestId('work-status-session-list-panel').querySelector<HTMLElement>('button')!;
  act(() => control.focus());

  fireEvent.keyDown(control, { key: 'Escape' });

  expect(opener).toHaveAttribute('aria-expanded', 'false');
  expect(opener).toHaveFocus();
});
