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
const planOf = (...ids: string[]): CleanupPlan => ({ stopId: 'stop', baseBranch: 'main', fetch: 'fetched', fetchedAt: null, remove: ids.map(item), kept: [] });
const held = (worktreeId: string, heldGb: number, cacheGb = 0): WorktreeOnDisk => ({ worktreeId, heldBytes: heldGb * GB, nodeModulesBytes: 0, wholeProfileBytes: cacheGb * GB, stayingOutputBytes: 0, outputStays: null });

const answers = buildOutputAnswers();
const measured: BuildOutputRead = { ...answers.somethingToClear, figure: { incrementalBytes: 0, wholeProfileBytes: 28 * GB, hasOutput: true, readAt: '2026-12-30T00:00:00Z', readingId: 'shown', worktrees: [held('done', 9), held('more', 7), held('large', 30, 20), held('small', 12, 8)] } };
type Removed = Became<'work_status_cleanup'>;
type Cleared = Became<'build_output_clear'>;
const REMOVED: Removed = { kind: 'done', did: { left: 'nothing', freeBeforeBytes: null, freeAfterBytes: null } };
const CHANGED: Removed = { kind: 'not-done', failure: { code: 'cleanup-changed', class: 'changed', retry: { kind: 'ask' } } };
const CLEARED: Cleared = { kind: 'done', did: { freeBytes: null, extent: 'whole' } };
const NOT_DELETED: Cleared = { kind: 'not-done', failure: { code: 'build-output-delete-failed', class: 'not-now', retry: { kind: 'ask' } } };

/** What Rust says; a press ends each of its targets as listed. */
const saying = () => ({ refuses: null as null | { code: 'build-output-reading-unknown'; class: 'changed'; retry: { kind: 'never' } }, refusesIn: null as string | null, others: {} as Record<string, () => BuildOutputRead>, disk: measured, plan: planOf('done'), found: planOf('done'), refusesRemoval: false, removes: [REMOVED] as Removed[], clears: [CLEARED, CLEARED] as Cleared[] });
let says = saying();
/** The worktrees each clear was asked for. */
let clearedOnly: (string[] | null | undefined)[] = [];
let worktreeReads = 0;
let namedReadings: string[] = [];
const STOPPED: Cleared = { kind: 'not-done', failure: { code: 'build-output-stopped', class: 'not-now', retry: { kind: 'ask' } } };

beforeEach(() => {
  says = saying();
  clearedOnly = [];
  worktreeReads = 0;
  namedReadings = [];
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1400 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 860 });
  closeCleanupDialog();
  native.invoke.mockReset();
  native.invoke.mockImplementation(invokeOf({
    build_output_read: ({ repositoryPath, readsWorktrees }) => {
      const other = says.others[repositoryPath];
      if (other) return other();
      worktreeReads += Number(readsWorktrees);
      return says.disk;
    },
    work_status_cleanup_plan: () => says.plan,
    acts_cut_off: () => [],
    build_output_elsewhere: () => ({ repositories: Object.keys(says.others).map((path) => ({ path, name: path.slice(1), shownPath: path, isOnSameDisk: path !== '/apart' })), hasMore: false }),
    work_status_cleanup: { offer: () => (says.refusesRemoval ? { refused: { code: 'cleanup-unsupported', class: 'outside', retry: { kind: 'never' } } } : { shown: says.found }), press: () => says.removes },
    build_output_clear: { offer: ({ repositoryPath, worktreeIds, readingId }) => {
      namedReadings.push(readingId);
      if (says.refuses && (says.refusesIn ?? repositoryPath) === repositoryPath) return { refused: says.refuses };
      clearedOnly.push(worktreeIds);
      return { shown: { worktreeIds: ['large', 'small'].filter((id) => worktreeIds?.includes(id) ?? id === 'large'), clearId: 'clear' } };
    }, press: () => says.clears },
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pressed = (name: string) => native.invoke.mock.calls.filter(([command, sent]) => command === name && (sent as { ask: string }).ask === 'press').length;
/** The counted list goes and that of the plan comes in. */
const planned = async () => {
  if (vi.isFakeTimers()) await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  else await waitFor(() => expect(screen.getByTestId('computer-clean-up')).not.toHaveAttribute('data-state', 'measuring'));
};
const open = async () => {
  const monitor = monitorOf({ root: '/shop', worktrees: [MAIN, tree('done'), tree('more'), tree('large'), tree('small')] });
  render(<IntlProvider locale="en" messages={en}><CleanUpTab monitor={monitor} /></IntlProvider>);
  await act(async () => undefined);
  if (says.disk !== answers.measuring) await planned();
};
const row = (id: string) => document.querySelector<HTMLElement>(`[data-worktree="${id}"]`)!;
const rowThatGoes = (id: string) => screen.getAllByTestId('clean-up-row').find((each) => each.dataset.worktree === id);
const pressAll = async () => {
  await act(async () => { fireEvent.click(await screen.findByTestId('clean-up-press')); });
};

it('offers no press before the sizes are read', async () => {
  says.disk = answers.measuring;
  await open();
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(en.workStatus.disk.measuring);
  // What stays is not known yet.
  expect(screen.getByRole('list', { name: words.worktrees })).toBeVisible();
  expect(screen.queryByText(words.staying)).toBeNull();
  expect(screen.queryByTestId('clean-up-press')).toBeNull();
  expect(screen.getAllByTestId('clean-up-kept')).toHaveLength(5);
});

it('removes nothing where the fetch finds one that no row showed, and shows it before the next press', async () => {
  says.found = planOf('done', 'more');
  await open();
  says.plan = says.found;
  await pressAll();
  await waitFor(() => expect(rowThatGoes('more')).toBeDefined());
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
  expect(rowThatGoes('large'), 'it stands with what goes while it can be tried again').toBeDefined();
  expect(row('large')).toHaveTextContent(words.notCleared);
  expect(screen.getByTestId('clean-up-does')).toHaveTextContent(words.notDeleted);
  expect(within(row('large')).getByTestId('clean-up-bar')).toHaveAttribute('data-left', '20');
  expect(row('small')).toHaveAttribute('data-gone', 'true');
});

it('shows a merged worktree that was refused at its turn as one that stays, and clears the rest', async () => {
  says.removes = [CHANGED];
  await open();
  await pressAll();
  await waitFor(() => expect(screen.getByTestId('computer-clean-up')).toHaveAttribute('data-state', 'ended'));
  expect(within(row('done')).getByTestId('clean-up-bar')).toHaveAttribute('data-tone', 'stays');
  expect(within(row('done')).getByText(words.why.needsLook)).toHaveAttribute('title', en.workStatus.cleanup.kept.changed);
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
  expect(screen.queryByText(words.notCleared)).toBeNull();
  expect(row('large')).toHaveTextContent(words.notYetCleared);
  expect(screen.getByTestId('computer-area-title')).toHaveTextContent(words.stopped);
  expect(screen.getByTestId('clean-up-again')).toHaveTextContent(en.workStatus.disk.clearMore.replace('{size}', '28'));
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

it('says why a branch did not go, and opens to every name', async () => {
  const branches = Array.from({ length: 30 }, (_, index) => ({ ...item(`old-${index}`), worktree: null, place: null }));
  says.plan = { ...planOf(), remove: branches };
  says.found = says.plan;
  says.removes = [CHANGED, ...branches.slice(1).map(() => REMOVED)];
  await open();
  const tile = screen.getByTestId('clean-up-branches');
  expect(screen.queryAllByTestId('clean-up-branch')).toHaveLength(0);
  fireEvent.click(within(tile).getByTestId('clean-up-more-branches'));
  expect(screen.getAllByTestId('clean-up-branch')).toHaveLength(30);
  await pressAll();
  await ended();
  expect(within(tile).getByText(words.why.needsLook)).toHaveAttribute('title', en.workStatus.cleanup.kept.changed);
  expect(within(screen.getAllByTestId('clean-up-branch')[0]!).getByText(words.why.needsLook)).toHaveAttribute('title', en.workStatus.cleanup.kept.changed);
});

it('fetches at a press while nothing merged stands, removes nothing, and shows what that found', async () => {
  says.plan = planOf();
  says.found = { ...planOf(), fetch: 'failed' };
  await open();
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-fetch')); });
  expect(screen.getByTestId('clean-up-more-room')).toHaveTextContent(words.fetchFailed);
  says.found = planOf('done');
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-fetch')); });
  await waitFor(() => expect(rowThatGoes('done')).toBeDefined());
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

it('names every other repository whose build cache goes, however many worktrees stand folded over them, and clears none that was not measured', async () => {
  const caches = Array.from({ length: 7 }, (_, index) => held(`cache-${index}`, 9, 4));
  const reads: string[] = [];
  const cacheOf = (path: string, gb: number) => () => {
    reads.push(path);
    return { ...measured, figure: { ...measured.figure!, wholeProfileBytes: gb * GB, worktrees: null, readAt: new Date(Date.now() + 1000).toISOString() } };
  };
  says.disk = { ...measured, figure: { ...measured.figure!, worktrees: caches } };
  says.others = { '/measured': cacheOf('/measured', 5), '/small': cacheOf('/small', 0.2), '/refused': () => answers.onAnotherSystem, '/apart': cacheOf('/apart', 90) };
  says.plan = planOf();
  render(<IntlProvider locale="en" messages={en}><CleanUpTab monitor={monitorOf({ root: '/many', worktrees: caches.map(({ worktreeId }) => tree(worktreeId)) })} /></IntlProvider>);
  await act(async () => undefined);
  await planned();
  expect(screen.getByTestId('clean-up-does')).not.toHaveTextContent('measured');
  expect(reads).toEqual([]);
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-measure')); });
  await waitFor(() => expect(screen.getByTestId('clean-up-measure')).toHaveTextContent(words.measureAgain));
  expect(screen.getAllByTestId('clean-up-named').map((line) => line.textContent)).toEqual([...Array.from({ length: 5 }, (_, index) => `cache-${index}4 GB`), 'measured/measured5 GB']);
  expect(reads, 'one on another disk is never read').not.toContain('/apart');
  expect(screen.getByTestId('computer-area-title')).toHaveTextContent('33 GB can be cleared');
});

it('measures again and offers the new amount where the sizes on the page were known no more, and clears nothing until the next press', async () => {
  const unknown = { code: 'build-output-reading-unknown', class: 'changed', retry: { kind: 'never' } } as const;
  says.plan = planOf();
  await open();
  await waitFor(() => expect(screen.getByTestId('computer-area-title')).toHaveTextContent('28 GB can be cleared'));
  says.refuses = unknown;
  says.disk = { ...measured, figure: { ...measured.figure!, readingId: 'new', worktrees: [held('done', 9), held('more', 7), held('large', 40, 31), held('small', 12, 8)] } };
  await pressAll();
  await waitFor(() => expect(screen.getByTestId('computer-area-title')).toHaveTextContent('39 GB can be cleared'));
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(words.sizesChanged);
  expect(pressed('build_output_clear')).toBe(0);
  says.refuses = null;
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-again')); });
  await waitFor(() => expect(row('large')).toHaveAttribute('data-gone', 'true'));
  expect(namedReadings).toEqual(['shown', 'new']);
});

it('measures again only the other repository that the press found changed', async () => {
  const reads: string[] = [];
  const cacheOf = (path: string) => () => {
    reads.push(path);
    return { ...measured, figure: { ...measured.figure!, wholeProfileBytes: 5 * GB, worktrees: null, readAt: new Date(Date.now() + 1000).toISOString() } };
  };
  says.others = { '/one': cacheOf('/one'), '/two': cacheOf('/two') };
  await open();
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-measure')); });
  await waitFor(() => expect(screen.getByTestId('clean-up-measure')).toHaveTextContent(words.measureAgain));
  says.refuses = { code: 'build-output-reading-unknown', class: 'changed', retry: { kind: 'never' } };
  says.refusesIn = '/two';
  reads.length = 0;
  await pressAll();
  const again = await screen.findByTestId('clean-up-again');
  expect(again).toHaveTextContent('5 GB');
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(words.sizesChangedRest);
  expect(reads.filter((path) => path === '/one'), 'read once for its free space').toHaveLength(1);
});

it('keeps the way back of what went when going on with the rest found more, and removes nothing', async () => {
  says.plan = planOf('done', 'more');
  says.found = says.plan;
  says.removes = [REMOVED, { kind: 'not-done', failure: { code: 'cleanup-stopped', class: 'not-now', retry: { kind: 'ask' } } }];
  await open();
  await pressAll();
  await ended();
  expect(row('more')).toHaveTextContent(words.notYetRemoved);
  says.found = planOf('more', 'small');
  await act(async () => { fireEvent.click(screen.getByTestId('clean-up-again')); });
  await waitFor(() => expect(screen.getByTestId('clean-up-says')).toHaveTextContent(words.foundMore));
  expect(screen.getByTestId('clean-up-put-back')).toBeVisible();
  expect(pressed('work_status_cleanup')).toBe(1);
});

it('says why no worktree could go, also where the build cache then went', async () => {
  says.refusesRemoval = true;
  await open();
  await pressAll();
  await ended();
  expect(row('large')).toHaveAttribute('data-gone', 'true');
  expect(screen.getByTestId('clean-up-removal-failure')).toHaveTextContent(en.failures['cleanup-unsupported']);
});

const UNJUDGED: BuildOutputRead = { ...measured, figure: { ...measured.figure!, worktrees: [held('done', 9), held('more', 7), { ...held('large', 30), stayingOutputBytes: 7 * GB, outputStays: 'untold' }, held('small', 12, 8)] } };
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it('reads a build cache that could not be judged again by itself, a few times, and offers it once it can go', async () => {
  vi.useFakeTimers();
  says.disk = UNJUDGED;
  await open();
  expect(row('large')).toHaveTextContent(words.why.untold);
  const before = worktreeReads;
  await wait(4000);
  expect(worktreeReads).toBe(before);
  await wait(2000);
  expect(worktreeReads).toBe(before + 1);
  await wait(25_000);
  expect(worktreeReads, 'the next no sooner than 30 s after').toBe(before + 1);
  await wait(200_000);
  expect(worktreeReads).toBe(before + 5);
  cleanup();
  await open();
  const again = worktreeReads;
  says.disk = measured;
  await wait(6000);
  expect(rowThatGoes('large')).toBeDefined();
  await wait(100_000);
  expect(worktreeReads).toBe(again + 1);
});

it('never reads again by itself under an open menu, nor after a press', async () => {
  vi.useFakeTimers();
  says.disk = UNJUDGED;
  says.plan = planOf('done');
  says.found = planOf('done', 'more');
  await open();
  const menu = document.body.appendChild(document.createElement('div'));
  menu.setAttribute('role', 'menu');
  const before = worktreeReads;
  await wait(20_000);
  expect(worktreeReads).toBe(before);
  menu.remove();
  fireEvent.click(screen.getByTestId('clean-up-press'));
  await wait(100);
  expect(screen.getByTestId('clean-up-says')).toHaveTextContent(words.foundMore);
  const after = worktreeReads;
  await wait(100_000);
  expect(worktreeReads).toBe(after);
});
