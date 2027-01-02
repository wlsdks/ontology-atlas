import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../../../messages/en.json';
import { runOf } from '../came/came.fixture';
import { ReadFirstStep } from './ReadFirstStep';

const onSee = vi.fn();
const draw = (checks: Parameters<typeof ReadFirstStep>[0]['checks']) =>
  render(<IntlProvider locale="en" messages={en}><ReadFirstStep files={3} checks={checks} isNext onSee={onSee} /></IntlProvider>);

it('offers the changes first, and says what failed in the place of how many files changed', () => {
  const { unmount } = draw(null);
  expect(screen.getByRole('heading')).toHaveTextContent('3 changed files');
  unmount();
  const run = runOf('test', { kind: 'failed', tests: 2 }, 10);
  draw({ stands: 'failed', rows: [{ kind: 'test', stands: 'failed', run, changedAfter: [], isBeforeRemoval: false }] });
  expect(screen.getByRole('heading')).toHaveTextContent('2 tests failed');
  expect(screen.getByTestId('work-left')).not.toHaveTextContent('3 changed files');
  fireEvent.click(screen.getByTestId('work-left-see'));
  expect(onSee).toHaveBeenCalledOnce();
});
