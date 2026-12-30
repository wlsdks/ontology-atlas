import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import enMessages from '../../../../../../messages/en.json';
import type { CleanupPlan } from '@/shared/contract/work-status';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { cleanupPlanSeen, closeCleanupDialog, hideCleanup, pressCleanup, putBackRemoved } from '@/widgets/work-monitor/model/cleanup-run';
import { CleanupButton } from './CleanupButton';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: native.invoke,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));

const REPOSITORY = '/work/shop';
const remove = ['one', 'two'].map(name => ({ key: `branch:${name}`, branch: name, sha: 'abc1234', worktree: name, place: `trees/${name}`, lastCommitAt: null, isWithoutWork: false }));
const plan: CleanupPlan = { stopId: 'stop', baseBranch: 'main', fetch: 'fetched', fetchedAt: null, remove, kept: [] };

afterEach(() => act(() => closeCleanupDialog()));

it('says what came back once Put back ran, not that it cleaned up', async () => {
  cleanupPlanSeen.write('seen-with-unused');
  native.invoke.mockImplementation(invokeOf({
    acts_cut_off: () => [],
    work_status_cleanup: { offer: () => ({ shown: plan }), press: () => remove.map(() => ({ kind: 'done', did: { left: 'nothing', freeBeforeBytes: null, freeAfterBytes: null } })) },
    work_status_cleanup_put_back: { offer: () => ({ shown: { keys: remove.map(item => item.key) } }), press: () => remove.map(() => ({ kind: 'done', did: 'whole' })) },
  }));
  render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <CleanupButton root={REPOSITORY} baseBranch="main" />
    </IntlProvider>,
  );
  const button = screen.getByTestId('work-status-cleanup');

  await act(() => pressCleanup(REPOSITORY));
  act(() => hideCleanup());
  expect(button).toHaveTextContent('Cleaned up · 2');

  await act(() => putBackRemoved());
  act(() => hideCleanup());
  expect(button).toHaveTextContent('2 of 2 are back in place.');
});
