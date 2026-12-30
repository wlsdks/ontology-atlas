import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { BuildOutputRead, CleanupItem, CleanupPlan, WorktreeOnDisk, WorktreeRow } from '@/shared/contract/work-status';
import type { Became } from '@/shared/lib/atlas-client/act';
import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { monitorOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { closeCleanupDialog } from '@/widgets/work-monitor/model/cleanup-run';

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
const item = (id: string): CleanupItem => ({ key: `branch:feat/${id}`, branch: `feat/${id}`, sha: 'abc1234', worktree: id, place: `trees/${id}`, lastCommitAt: null, isWithoutWork: false });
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
/** The worktrees each clear was asked for. */
let clearedOnly: (string[] | null | undefined)[] = [];
let worktreeReads = 0;
const STOPPED: Cleared = { kind: 'not-done', failure: { code: 'build-output-stopped', class: 'not-now', retry: { kind: 'ask' } } };

beforeEach(() => {
  says = saying();
  clearedOnly = [];
  worktreeReads = 0;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1400 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 860 });
  closeCleanupDialog();
  native.invoke.mockReset();
  native.invoke.mockImplementation(invokeOf({
    build_output_read: ({ readsWorktrees }) => {
      worktreeReads += Number(readsWorktrees);
      return says.disk;
    },
    work_status_cleanup_plan: () => says.plan,
    acts_cut_off: () => [],
    work_status_cleanup: { offer: () => ({ shown: says.found }), press: () => says.removes },
    build_output_clear: { offer: ({ worktreeIds }) => {
      clearedOnly.push(worktreeIds);
      return { shown: { worktreeIds: ['large', 'small'].filter((id) => worktreeIds?.includes(id)) } };
    }, press: () => says.clears },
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

const ended = () => waitFor(() => expect(screen.getByTestId('computer-clean-up')).toHaveAttribute('data-state', 'ended'));

it('names the worktrees whose build cache may go, and the next time only those left', async () => {
  says.clears = [NOT_DELETED, CLEARED];
  await open();
  await pressAll();
  says.clears = [CLEARED];
  await act(async () => { fireEvent.click(await screen.findByTestId('clean-up-again')); });
  await waitFor(() => expect(row('large')).toHaveAttribute('data-gone', 'true'));
  expect(clearedOnly).toEqual([['large', 'small'], ['large']]);
});

it('calls a stop before the first folder no failure, and offers the rest', async () => {
  says.clears = [STOPPED, STOPPED];
  await open();
  await pressAll();
  await ended();
  expect(screen.queryByText(words.failed)).toBeNull();
  expect(screen.getByTestId('clean-up-again')).toHaveTextContent(words.press.replace('{size}', '28'));
});

it('keeps what it told of the removal once Work let that go, without the Put back that is gone', async () => {
  await open();
  await pressAll();
  await ended();
  expect(screen.getByTestId('clean-up-put-back')).toBeVisible();
  act(() => closeCleanupDialog());
  expect(row('done')).toHaveAttribute('data-gone', 'true');
  expect(screen.queryByTestId('clean-up-put-back')).toBeNull();
});

it('says that a worktree too small for a bar went', async () => {
  says.disk = { ...measured, figure: { ...measured.figure!, worktrees: [held('done', 0.4), held('large', 30, 20), held('small', 12, 8)] } };
  await open();
  expect(row('done')).toHaveTextContent(words.small);
  await pressAll();
  await ended();
  expect(row('done')).toHaveTextContent(words.removed);
  expect(row('done')).not.toHaveTextContent(words.small);
});

it('says why a branch did not go, and opens the tile to every name', async () => {
  const branches = Array.from({ length: 30 }, (_, index) => ({ ...item(`old-${index}`), worktree: null, place: null }));
  says.plan = { ...planOf(), remove: branches };
  says.found = says.plan;
  says.removes = [CHANGED, ...branches.slice(1).map(() => REMOVED)];
  await open();
  const tile = screen.getByTestId('clean-up-branches');
  expect(within(tile).queryByText('feat/old-29')).toBeNull();
  fireEvent.click(within(tile).getByTestId('clean-up-more-branches'));
  expect(within(tile).getByText('feat/old-29')).toBeVisible();
  await pressAll();
  await ended();
  expect(within(tile).getByText(words.why.needsLook).parentElement).toHaveAttribute('title', en.workStatus.cleanup.kept.changed);
  expect(within(tile).getByText('feat/old-0').parentElement).toHaveAttribute('title', en.workStatus.cleanup.kept.changed);
});

it('fetches at a press while nothing merged stands, removes nothing, and shows what that found', async () => {
  says.plan = planOf();
  says.found = { ...planOf(), fetch: 'failed' };
  await open();
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-fetch')); });
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(words.fetchFailed);
  says.found = planOf('done');
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-fetch')); });
  await waitFor(() => expect(row('done')).toBeDefined());
  expect(screen.queryByTestId('clean-up-fetch')).toBeNull();
  expect(pressed('work_status_cleanup')).toBe(0);
});

it('reads the sizes again where a worktree stands that the last reading did not know', async () => {
  const page = (...ids: string[]) => <IntlProvider locale="en" messages={en}><CleanUpTab monitor={monitorOf({ root: '/again', worktrees: ids.map(tree) })} /></IntlProvider>;
  const { rerender } = render(page('done', 'large'));
  await act(async () => undefined);
  const before = worktreeReads;
  rerender(page('done', 'large', 'made'));
  await act(async () => undefined);
  expect(worktreeReads).toBe(before + 1);
});
