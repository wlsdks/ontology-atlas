import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '@/messages/en.json';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { TaskTicket } from './TaskTicket';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
const rows = [
  { kind: 'damaged', number: 'T-3' },
  { kind: 'ticket', row: { number: 'T-2', title: 'Fix the coupon total', task: 'coupon' } },
  { kind: 'ticket', row: { number: 'T-1', title: 'Pay in parts', task: null } },
];
vi.mock('@/shared/lib/tickets/use-tickets', () => ({ useTickets: (root: string) => ({ value: root === '/shop' ? { kind: 'read', rows } : undefined }) }));

const show = (id: string) => render(<IntlProvider locale="en" messages={en}><TaskTicket task={{ id } as StartedTask} shown="/shop" /></IntlProvider>);

it('leads from a task to its own ticket, and shows nothing for a task without one', () => {
  const { unmount } = show('coupon');
  expect(screen.getByRole('link', { name: 'Ticket T-2' })).toHaveAttribute('href', expect.stringContaining('/tickets/?ticket=T-2'));
  unmount();
  show('started-with-none');
  expect(screen.queryByRole('link')).toBeNull();
});
