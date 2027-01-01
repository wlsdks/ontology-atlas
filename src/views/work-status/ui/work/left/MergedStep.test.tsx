import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import en from '../../../../../../messages/en.json';
import { MergedStep } from './MergedStep';

vi.mock('../removal/RemoveQuestion', () => ({
  RemoveQuestion: ({ onStay }: { onStay: () => void }) => <div role="alertdialog"><button type="button" onClick={onStay}>Cancel</button></div>,
}));

it('says where merged work is, and deletes the task only after the question', () => {
  render(<IntlProvider locale="en" messages={en}><MergedStep task={startedTask} base="main" /></IntlProvider>);
  expect(screen.getByRole('heading')).toHaveTextContent('Merged into main');
  fireEvent.click(screen.getByTestId('work-merged-remove'));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByTestId('work-merged-remove'), 'staying returns to where it was asked').toHaveFocus();
});
