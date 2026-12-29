import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import { LoneStub, PaperTicket } from './paper-ticket';

const halves = () => [...screen.getByTestId('ticket').querySelectorAll('[data-half]')].map((half) => half.textContent);

it('draws the strip that goes only while it tears, and the same words before and after', () => {
  const { rerender } = render(<PaperTicket testId="ticket" stub="Set" body="Done" isTorn={false} />);
  const joined = halves();
  expect(joined).toEqual(['Set', 'Done']);
  rerender(<PaperTicket testId="ticket" stub="Set" body="Done" isTorn isTearing />);
  const ticket = screen.getByTestId('ticket');
  expect(ticket).toHaveAttribute('data-torn');
  expect(ticket.querySelector('.paper-ticket-tear')).toHaveAttribute('aria-hidden');
  expect(halves()).toEqual(joined);
  rerender(<PaperTicket testId="ticket" stub="Set" body="Done" isTorn isTearing={false} />);
  expect(ticket.querySelector('.paper-ticket-tear')).toBeNull();
});

it('leaves the place of the missing half to what is said there', () => {
  render(<LoneStub testId="stub" stub="Written">Nobody took it</LoneStub>);
  expect(within(screen.getByTestId('stub')).getByText('Nobody took it')).toHaveClass('paper-ticket-vacant');
});
