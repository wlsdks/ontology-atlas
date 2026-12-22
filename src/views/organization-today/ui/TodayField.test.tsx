import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { waitFor } from '@/tests/helpers/wait-for';

import { TodayField } from './TodayField';

const field = () => screen.getByTestId('today-field');
const show = (folder: string, onKeep = vi.fn(async () => true)) =>
  render(<TodayField folder={folder} label="Write what you just heard" what="Enter keeps it" disabled={false} onKeep={onKeep} />);

it('keeps a half-written note per folder until it is kept', async () => {
  show('/work/acme');
  fireEvent.change(field(), { target: { value: 'Refunds wait for Mina' } });
  cleanup();
  show('/work/other');
  expect(field()).toHaveValue('');
  cleanup();
  const onKeep = vi.fn(async () => true);
  show('/work/acme', onKeep);
  expect(field()).toHaveValue('Refunds wait for Mina');
  fireEvent.keyDown(field(), { key: 'Enter' });
  await waitFor(() => expect(field()).toHaveValue(''));
  expect(onKeep).toHaveBeenCalledWith('Refunds wait for Mina');
  cleanup();
  show('/work/acme');
  expect(field()).toHaveValue('');
});
