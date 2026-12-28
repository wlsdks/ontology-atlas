import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import messages from '../../../../../../messages/en.json';
import { MappingRunRequestsDialog } from './MappingRunRequestsDialog';

it('tells the requests of one day apart by their time', () => {
  const item = (part: number, at: string | null) => ({ key: `${part}`, label: `Part ${part}`, at, sessionId: `s-${part}` });
  render(
    <IntlProvider locale="en" timeZone="UTC" messages={messages}>
      <MappingRunRequestsDialog items={[item(1, '2026-01-05T09:41:00Z'), item(2, '2026-01-05T11:05:00Z'), item(3, null)]} canOpen onOpen={vi.fn()} onClose={vi.fn()} />
    </IntlProvider>,
  );
  expect(screen.getAllByTestId('mapping-run-requests-item').map(({ textContent }) => textContent)).toEqual(['Part 1Jan 5 09:41', 'Part 2Jan 5 11:05', 'Part 3']);
});
