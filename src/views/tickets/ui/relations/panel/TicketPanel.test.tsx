import { IntlProvider } from 'use-intl';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import type { LinesRead, TicketInTime } from '@/shared/contract/tickets';

import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';

import en from '../../../../../../messages/en.json';
import { useTicketWords } from '../../use-ticket-words';
import { TicketPanel } from './TicketPanel';

const VAULT = { manifest: { docs: [] } } as unknown as FixedVault;
const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ticketWith = (lines: LinesRead): TicketInTime => ({ number: 'T-7', title: 'Keep the cart', state: 'merged', agent: null, beganAt: '2026-12-31T08:00:00.000Z', endedAt: '2026-12-31T09:29:00.000Z', waitingSinceAt: null, left: 0, leftForPerson: 0, lines });

function Shown({ lines, by = [], unmerged = [] }: { lines: LinesRead; by?: [string, number][]; unmerged?: string[] }) {
  const words = useTicketWords(NOW);
  const rewrites = { by: by.map(([number, each]) => ({ number, lines: each, isDrawn: true })), of: [] };
  return <TicketPanel number="T-7" told={ticketWith(lines)} rewrites={rewrites} titleOf={(number) => number} ticketOf={(number) => ({ ...ticketWith(lines), number, state: unmerged.includes(number) ? 'working' : 'merged' })} opened={{ value: undefined, hasFailed: true, askAgain: () => {} } as never} words={words} onTicket={() => {}} onList={() => {}} />;
}
const show = (shown: React.ReactElement) => render(<IntlProvider locale="en" messages={en} timeZone="UTC"><FixedLocalVault vault={VAULT}>{shown}</FixedLocalVault></IntlProvider>).container;

const filled = (panel: HTMLElement) => [...panel.querySelectorAll('i')].map(({ style }) => parseFloat(style.width)).reduce((sum, each) => sum + each, 0);

it('sums the lines of later tickets only where no two can have changed the same one', () => {
  const lines = { kind: 'read', added: 40 } as const;
  const merged = show(<Shown lines={lines} by={[['T-8', 20], ['T-9', 10]]} unmerged={['T-9']} />);
  expect(merged.textContent).toContain('30 of the 40');
  expect(filled(merged)).toBeCloseTo(75);
  const both = show(<Shown lines={lines} by={[['T-8', 50], ['T-9', 30]]} unmerged={['T-8', 'T-9']} />);
  expect(both.textContent).not.toContain('of the 40');
  expect(both.textContent, 'the bar names what it is measured against').toContain('It added 40 lines');
  expect(both.textContent).toContain('50 lines');
  expect(filled(both)).toBeCloseTo(100);
});

it('says why nothing can be told of a ticket that shares its commit with other work', () => {
  show(<Shown lines={{ kind: 'untold' }} />);
  expect(screen.getByTestId('tickets-panel-changed-by').textContent).toContain('Its commit also holds other work, so this cannot be checked');
});

it('tells exactly how long the ticket took', () => {
  expect(show(<Shown lines={{ kind: 'none' }} />).textContent).toContain('1h 29m');
});
