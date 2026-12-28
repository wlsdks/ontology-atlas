import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import { FileBlocks } from './file-blocks';
import { LoneStub, PaperTicket, type TicketLine } from './paper-ticket';

const LINES: TicketLine[] = [{ key: 'head', starts: 'ticket', promise: 'Set', result: 'Done' }, { key: 'only set', promise: 'Not touched' }, { key: 'last', ends: 'ticket', promise: 'Green', result: 'Passed' }];
const halves = () => [...screen.getByTestId('ticket').querySelectorAll('[data-half]')].map((half) => [...half.children].map((line) => line.textContent));

it('keeps a promise and its result on one line, also where one side says nothing', () => {
  render(<PaperTicket testId="ticket" lines={LINES} isTorn={false} isTearing={false} />);
  expect(halves()).toEqual([['Set', 'Not touched', 'Green'], ['Done', '', 'Passed']]);
  expect(screen.getByTestId('ticket').style.getPropertyValue('--ticket-rows')).toBe('3');
});

it('draws the strip that goes only while it tears, and the same words before and after', () => {
  const { rerender } = render(<PaperTicket testId="ticket" lines={LINES} isTorn={false} isTearing={false} />);
  const joined = halves();
  rerender(<PaperTicket testId="ticket" lines={LINES} isTorn isTearing />);
  const ticket = screen.getByTestId('ticket');
  expect(ticket).toHaveAttribute('data-torn');
  expect(ticket.querySelector('.paper-ticket-tear')).toHaveAttribute('aria-hidden');
  expect(halves()).toEqual(joined);
  rerender(<PaperTicket testId="ticket" lines={LINES} isTorn isTearing={false} />);
  expect(ticket.querySelector('.paper-ticket-tear')).toBeNull();
});

it('leaves the place of the missing half to what is said there', () => {
  render(<LoneStub testId="stub" stub="Written">Nobody took it</LoneStub>);
  expect(within(screen.getByTestId('stub')).getByText('Nobody took it')).toHaveClass('paper-ticket-vacant');
});

it('walks the files of a place with the arrows from one stop of Tab', () => {
  const files = ['a.ts', 'b.ts', 'c.ts'].map((path, at) => ({ path, lines: 9 - at, says: path }));
  render(<FileBlocks label="Changed in the menu" files={files} scale={{ sharePercent: 1, isSmall: false }} />);
  const blocks = within(screen.getByRole('list', { name: 'Changed in the menu' })).getAllByRole('listitem');
  const stops = () => blocks.map(({ tabIndex }) => tabIndex);
  expect(stops()).toEqual([0, -1, -1]);
  fireEvent.keyDown(blocks[0]!, { key: 'End' });
  expect(blocks[2]).toHaveFocus();
  expect(stops()).toEqual([-1, -1, 0]);
  fireEvent.keyDown(blocks[2]!, { key: 'ArrowLeft' });
  expect(blocks[1]).toHaveFocus();
});
