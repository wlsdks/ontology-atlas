import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { BuildOutputRead, CleanupItem, CleanupPlan, WorktreeOnDisk, WorktreeRow } from '@/shared/contract/work-status';
import type { Became } from '@/shared/lib/atlas-client/act';
import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { monitorOf } from '@/widgets/work-monitor/model/monitor.fixture';

import en from '../../../../../messages/en.json';
import { CleanUpTab } from './CleanUpTab';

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
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });

const GB = 1_000_000_000;
const words = en.thisComputer.cleanUp;
const tree = (id: string): WorktreeRow => ({
  id, path: `/shop/trees/${id}`, branch: `feat/${id}`, head: 'abc', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1, lastCommitAt: 1, lastCommitAuthor: null, lock: null, agentProcesses: [],
});
const MAIN: WorktreeRow = { ...tree('main'), path: '/shop', branch: 'main', mainCheckout: true };
const item = (id: string): CleanupItem => ({ key: `branch:feat/${id}`, branch: `feat/${id}`, sha: 'abc1234', worktree: id, place: `trees/${id}`, lastCommitAt: null });
const planOf = (...ids: string[]): CleanupPlan => ({ baseBranch: 'main', fetch: 'fetched', fetchedAt: null, remove: ids.map(item), kept: [] });
const held = (worktreeId: string, heldGb: number, cacheGb = 0): WorktreeOnDisk => ({ worktreeId, heldBytes: heldGb * GB, wholeProfileBytes: cacheGb * GB, outputStays: null });

const answers = buildOutputAnswers();
const measured: BuildOutputRead = { ...answers.somethingToClear, figure: { incrementalBytes: 0, wholeProfileBytes: 28 * GB, hasOutput: true, readAt: '2026-12-30T00:00:00Z', worktrees: [held('done', 9), held('more', 7), held('large', 30, 20), held('small', 12, 8)] } };
type Removed = Became<'work_status_cleanup'>;
type Cleared = Became<'build_output_clear'>;
const REMOVED: Removed = { kind: 'done', did: { left: 'nothing', freeBeforeBytes: null, freeAfterBytes: null } };
const CHANGED: Removed = { kind: 'not-done', failure: { code: 'cleanup-changed', class: 'changed', retry: { kind: 'ask' } } };
const CLEARED: Cleared = { kind: 'done', did: { freeBytes: null, extent: 'whole' } };
const NOT_DELETED: Cleared = { kind: 'not-done', failure: { code: 'build-output-delete-failed', class: 'not-now', retry: { kind: 'ask' } } };

/** What Rust says; a press ends each of its targets as listed. */
const saying = () => ({ disk: measured, plan: planOf('done'), found: planOf('done'), removes: [REMOVED] as Removed[], clears: [CLEARED, CLEARED] as Cleared[] });
let says = saying();

beforeEach(() => {
  says = saying();
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1400 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 860 });
  native.invoke.mockReset();
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => says.disk,
    work_status_cleanup_plan: () => says.plan,
    acts_cut_off: () => [],
    work_status_cleanup: { offer: () => ({ shown: says.found }), press: () => says.removes },
    build_output_clear: { offer: () => ({ shown: { worktreeIds: ['large', 'small'] } }), press: () => says.clears },
  }));
});
afterEach(cleanup);

const pressed = (name: string) => native.invoke.mock.calls.filter(([command, sent]) => command === name && (sent as { ask: string }).ask === 'press').length;
const open = async () => {
  const monitor = monitorOf({ root: '/shop', worktrees: [MAIN, tree('done'), tree('more'), tree('large'), tree('small')] });
  render(<IntlProvider locale="en" messages={en}><CleanUpTab monitor={monitor} /></IntlProvider>);
  await act(async () => undefined);
};
const row = (id: string) => screen.getAllByTestId('clean-up-row').find((each) => each.dataset.worktree === id)!;
const pressAll = async () => {
  await act(async () => { fireEvent.click(await screen.findByTestId('clean-up-press')); });
};

it('offers no press before the sizes are read', async () => {
  says.disk = answers.measuring;
  await open();
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(en.workStatus.disk.measuring);
  expect(screen.queryByTestId('clean-up-press')).toBeNull();
  expect(screen.getAllByTestId('clean-up-kept')).toHaveLength(5);
});

it('removes nothing where the fetch finds one that no row showed, and shows it before the next press', async () => {
  says.found = planOf('done', 'more');
  await open();
  says.plan = says.found;
  await pressAll();
  await waitFor(() => expect(row('more')).toBeDefined());
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(words.foundMore);
  expect([pressed('work_status_cleanup'), pressed('build_output_clear')]).toEqual([0, 0]);
  await pressAll();
  expect(pressed('work_status_cleanup')).toBe(1);
});

it('keeps the bar of the one that failed and offers it alone again', async () => {
  says.clears = [NOT_DELETED, CLEARED];
  await open();
  await pressAll();
  const again = await screen.findByTestId('clean-up-again');
  expect(again).toHaveTextContent('20 GB');
  expect(row('large')).toHaveTextContent(words.failed);
  expect(within(row('large')).getByTestId('clean-up-bar')).toHaveAttribute('data-left', '20');
  expect(row('small')).toHaveAttribute('data-gone', 'true');
});

it('shows a merged worktree that was refused at its turn as one that stays, and clears the rest', async () => {
  says.removes = [CHANGED];
  await open();
  await pressAll();
  await waitFor(() => expect(screen.getByTestId('computer-clean-up')).toHaveAttribute('data-state', 'ended'));
  expect(within(row('done')).getByTestId('clean-up-bar')).toHaveAttribute('data-tone', 'stays');
  expect(within(row('done')).getByText(words.why.needsLook).parentElement).toHaveAttribute('title', en.workStatus.cleanup.kept.changed);
  expect(row('large')).toHaveAttribute('data-gone', 'true');
});
