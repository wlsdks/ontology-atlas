import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CleanupPlan } from '@/shared/contract/work-status';
import type { Became, Step } from '@/shared/lib/atlas-client/act';
import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';
import { invokeOf, type ActFakes, type AnswerOf, type OperationFakes } from '@/tests/helpers/fake-operations';

import { canPutBack, cleanupPlanSeen, closeCleanupDialog, confirmCleanup, hideCleanup, pressCleanup, putBackRemoved, removeShown, useCleanup, useCutOffRemoval } from './cleanup-run';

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

type Removed = Became<'work_status_cleanup'>;
type PutBack = Became<'work_status_cleanup_put_back'>;
const REPOSITORY = '/work/shop';
const items = ['one', 'two'].map(name => ({ key: `branch:${name}`, branch: name, sha: 'abc1234', worktree: name, place: `trees/${name}`, lastCommitAt: null, isWithoutWork: false }));
const plan: CleanupPlan = { stopId: 'stop', baseBranch: 'main', fetch: 'fetched', fetchedAt: null, remove: items, kept: [] };
const removed: Removed = { kind: 'done', did: { left: 'nothing', freeBeforeBytes: 10, freeAfterBytes: 20 } };
const STOPPED: Removed = { kind: 'not-done', failure: { code: 'cleanup-stopped', class: 'not-now', retry: { kind: 'ask' } } };
const back = (did: 'whole' | 'settings-stopped' | 'files-held'): PutBack => ({ kind: 'done', did });
const keys = items.map(item => item.key).reverse();

const UNREAD: AnswerOf<'acts_cut_off'> = { refused: { code: 'another-atlas', class: 'not-now', retry: { kind: 'never' } } };
const cutOffRow: CutOffAct = { id: 'o1', n: 0, act: 'work_status_cleanup', atMs: 5, on: 'one', isOfANewerAtlas: false, inOpenFolder: null, inCodeFolder: true };
let cutOff: CutOffAct[] | 'unread' = [];
const dismissed = vi.fn();
function rust(fakes: ActFakes & OperationFakes) {
  const operations: OperationFakes = { acts_cut_off: () => (cutOff === 'unread' ? UNREAD : cutOff) };
  native.invoke.mockImplementation(invokeOf({ ...fakes, ...operations }, (command, input) => (command === 'acts_cut_off_dismiss' ? dismissed(input) : Promise.reject(new Error(command)))));
}
const asked = (name: string, ask: string) => native.invoke.mock.calls.filter(([command, sent]) => command === name && (sent as { ask: string }).ask === ask).length;
const removal = (press: () => Removed[] | Promise<Removed[]>): ActFakes => ({ work_status_cleanup: { offer: () => ({ shown: plan }), press } });
const shown = () => renderHook(() => useCleanup()).result.current;
const statuses = () => shown().rows.map(row => row.status);

beforeEach(() => {
  native.invoke.mockReset();
  cleanupPlanSeen.write('seen-with-unused');
  cutOff = [];
  dismissed.mockReset();
});
afterEach(() => act(() => closeCleanupDialog()));

describe('a press on a page that showed every row', () => {
  const both = new Map(items.map((item) => [item.key, true]));

  it('removes without the dialog, also the first time on this Mac', async () => {
    cleanupPlanSeen.write('unseen');
    rust(removal(() => [removed, removed]));
    await act(async () => expect(await removeShown(REPOSITORY, both, new AbortController().signal)).toEqual({ came: 'over', free: { before: 10, after: 20 } }));
    expect(shown()).toMatchObject({ open: false, phase: 'done' });
    expect(cleanupPlanSeen.read(), 'no plan was read in the dialog').toBe('unseen');
  });

  it.each([
    ['one it did not show', new Map([['branch:one', true]])],
    ['a worktree where it showed a branch alone', new Map([['branch:one', true], ['branch:two', false]])],
  ])('removes nothing once the plan holds %s', async (_, showed) => {
    rust(removal(() => [removed, removed]));
    await act(async () => expect(await removeShown(REPOSITORY, showed, new AbortController().signal)).toEqual({ came: 'foundMore' }));
    expect(asked('work_status_cleanup', 'press')).toBe(0);
  });

  it('presses nothing where the stop came while it fetched, and names its own removal in one that comes later', async () => {
    rust(removal(() => [removed, removed]));
    const early = new AbortController();
    early.abort();
    await act(async () => expect(await removeShown(REPOSITORY, both, early.signal)).toEqual({ came: 'stopped' }));
    expect(asked('work_status_cleanup', 'press')).toBe(0);
    const late = new AbortController();
    const stopped: unknown[] = [];
    rust({ ...removal(() => { late.abort(); return [removed, removed]; }), work_status_cleanup_stop: ({ stopId }) => { stopped.push(stopId); return null; } });
    await act(async () => void (await removeShown(REPOSITORY, both, late.signal)));
    expect(stopped).toEqual(['stop']);
  });

  it('asks first after a removal that was cut off, and lets go where the answer is no', async () => {
    cutOff = [cutOffRow];
    rust(removal(() => [removed, removed]));
    let came: unknown;
    act(() => void removeShown(REPOSITORY, both, new AbortController().signal).then((answer) => { came = answer; }));
    await waitFor(() => expect(shown()).toMatchObject({ open: true, phase: 'confirm' }));
    act(() => closeCleanupDialog());
    await waitFor(() => expect(came).toEqual({ came: 'left' }));
    expect(asked('work_status_cleanup', 'press')).toBe(0);
  });

  it('hears the stop at that question, and in the removal it said yes to', async () => {
    cutOff = [cutOffRow];
    const stopped: unknown[] = [];
    let end = (_: Removed[]) => {};
    rust({ ...removal(() => new Promise((resolve) => { end = resolve; })), work_status_cleanup_stop: ({ stopId }) => { stopped.push(stopId); return null; } });
    const ask = async () => {
      const stop = new AbortController();
      let over: ReturnType<typeof removeShown> | undefined;
      act(() => { over = removeShown(REPOSITORY, both, stop.signal); });
      await waitFor(() => expect(shown().phase).toBe('confirm'));
      return { stop, over: over! };
    };
    const atQuestion = await ask();
    act(() => atQuestion.stop.abort());
    await act(async () => expect(await atQuestion.over).toEqual({ came: 'stopped' }));
    expect(stopped).toEqual([]);

    const confirmed = await ask();
    await act(async () => confirmCleanup());
    act(() => confirmed.stop.abort());
    expect(stopped).toEqual(['stop']);
    await act(async () => { end([removed, { kind: 'not-done', failure: { code: 'cleanup-stopped', class: 'not-now', retry: { kind: 'ask' } } }]); await confirmed.over; });
    expect(statuses()).toEqual(['removed', 'kept']);
    expect(dismissed, 'the one it left was not the one that was cut off').toHaveBeenCalledTimes(1);
  });

  it('asks about a cut-off removal again where the stop left it', async () => {
    cutOff = [cutOffRow];
    rust(removal(() => [STOPPED, STOPPED]));
    let over: Promise<unknown> | undefined;
    act(() => { over = removeShown(REPOSITORY, both, new AbortController().signal); });
    await waitFor(() => expect(shown().phase).toBe('confirm'));
    await act(async () => { confirmCleanup(); await over; });
    expect(dismissed).not.toHaveBeenCalled();
  });

  it('keeps what an earlier press removed for Put back until a later one removes something', async () => {
    const found = [...items, { ...items[0]!, key: 'branch:new' }];
    let offered = items;
    let ends = [removed, STOPPED];
    const putBackOf: string[] = [];
    rust({
      work_status_cleanup: { offer: () => ({ shown: { ...plan, remove: offered } }), press: () => ends },
      work_status_cleanup_put_back: { offer: ({ removal: id }) => { putBackOf.push(id); return { shown: { keys: [items[0]!.key] } }; }, press: () => [back('whole')] },
    });
    const again = (signal = new AbortController().signal) => act(async () => (await removeShown(REPOSITORY, both, signal)).came);
    await again();
    const first = shown().rows;
    const isKept = () => {
      expect(canPutBack(shown())).toBe(true);
      expect(shown().rows).toBe(first);
    };
    const early = new AbortController();
    early.abort();
    expect(await again(early.signal)).toBe('stopped');
    isKept();
    offered = found;
    expect(await again()).toBe('foundMore');
    isKept();
    offered = [];
    expect(await again()).toBe('over');
    isKept();
    offered = items;
    ends = [STOPPED, STOPPED];
    expect(await again()).toBe('over');
    isKept();
    ends = [STOPPED, removed];
    await again();
    expect(statuses(), 'the later one is what comes back now').toEqual(['kept', 'removed']);
    act(() => closeCleanupDialog());
    expect(shown().phase).toBe('idle');

    ends = [removed, STOPPED];
    await again();
    await again(early.signal);
    await act(() => putBackRemoved());
    expect(statuses()).toEqual(['putBack', 'kept']);
    expect(putBackOf).toHaveLength(1);
  });
});

describe('the cleanup run', () => {
  it('ends every row from the answer when no step arrived', async () => {
    rust(removal(() => [removed, { kind: 'unknown' }]));
    await act(() => pressCleanup(REPOSITORY));
    expect(statuses()).toEqual(['removed', 'unknown']);
    expect(shown().phase).toBe('done');
  });

  it('says unknown of what no step told when the answer is lost, and offers no removal of it', async () => {
    rust({
      work_status_cleanup: {
        offer: () => ({ shown: plan }),
        press: tell => {
          tell({ n: 0, became: removed } satisfies Step<'work_status_cleanup'>);
          return Promise.reject(new Error('the window lost the answer'));
        },
      },
    });
    await act(() => pressCleanup(REPOSITORY));
    expect(statuses()).toEqual(['removed', 'unknown']);
    act(() => confirmCleanup());
    expect(asked('work_status_cleanup', 'press')).toBe(1);
  });

  it('keeps a run and its result while the screen is away, and removes nothing twice', async () => {
    let end: (told: Removed[]) => void = () => {};
    rust(removal(() => new Promise(resolve => { end = resolve; })));
    let running: Promise<void> = Promise.resolve();
    await act(async () => { running = pressCleanup(REPOSITORY); });
    act(() => hideCleanup());
    await act(() => pressCleanup(REPOSITORY));
    expect(shown()).toMatchObject({ phase: 'removing', open: true });
    act(() => hideCleanup());
    await act(async () => { end([removed, removed]); await running; });
    await act(() => pressCleanup(REPOSITORY));
    expect(shown()).toMatchObject({ phase: 'done', open: true });
    expect(statuses()).toEqual(['removed', 'removed']);
    expect([asked('work_status_cleanup', 'offer'), asked('work_status_cleanup', 'press')]).toEqual([1, 1]);
  });

  it.each<[string, CutOffAct[] | 'unread', boolean, boolean]>([
    ['of this repository', [cutOffRow], true, true],
    ['of a repository its line does not say', [{ ...cutOffRow, inCodeFolder: null }], true, false],
    ['in a log that could not be read', 'unread', true, false],
    ['of another repository', [{ ...cutOffRow, on: 'three', inCodeFolder: false }], false, false],
    ['of another folder, whose branch is here', [{ ...cutOffRow, inCodeFolder: false }], true, false],
    ['of a server', [{ ...cutOffRow, act: 'server_stop' }], false, false],
  ])('after a cut-off removal %s it asks (or not), and Remove answers for that row alone', async (_whose, rows, asks, answers) => {
    cutOff = rows;
    rust(removal(() => [removed, removed]));
    await act(() => pressCleanup(REPOSITORY));
    expect(shown().phase).toBe(asks ? 'confirm' : 'done');
    if (!asks) return;
    expect(shown().rows.map(({ item }) => item.branch)).toEqual(['one', 'two']);
    expect(asked('work_status_cleanup', 'press')).toBe(0);
    await act(async () => confirmCleanup());
    expect(statuses()).toEqual(['removed', 'removed']);
    expect(dismissed.mock.calls).toEqual(answers ? [[{ id: 'o1', n: 0 }]] : []);
  });

  it('keeps the row of a cut-off removal when the Remove that answers it was refused', async () => {
    cutOff = [cutOffRow];
    rust({ work_status_cleanup: { offer: () => ({ shown: plan }), press: () => ({ refused: { code: 'offer-expired', class: 'changed', retry: { kind: 'never' } } }) } });
    await act(() => pressCleanup(REPOSITORY));
    await act(async () => confirmCleanup());
    expect(shown().phase).toBe('failed');
    expect(dismissed).not.toHaveBeenCalled();
  });

  it('tells a repository alone in its folder that a removal was cut off there', async () => {
    cutOff = [cutOffRow];
    rust({});
    const { result, rerender } = renderHook(({ enabled }) => useCutOffRemoval(REPOSITORY, enabled), { initialProps: { enabled: false } });
    expect(result.current).toBe(false);
    rerender({ enabled: true });
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('says why a whole press was refused', async () => {
    rust({ work_status_cleanup: { offer: () => ({ shown: plan }), press: () => ({ refused: { code: 'offer-expired', class: 'changed', retry: { kind: 'never' } } }) } });
    await act(() => pressCleanup(REPOSITORY));
    expect(shown()).toMatchObject({ phase: 'failed', failure: 'offer-expired' });
  });

  it.each([['settings-stopped', 'settingsStopped'], ['files-held', 'filesHeld']] as const)('offers Put back again after %s until every row is back whole', async (did, status) => {
    const told: PutBack[][] = [[back('whole'), back(did)], [back('whole')]];
    const offers = [keys, [items[0]!.key]];
    rust({
      ...removal(() => [removed, removed]),
      work_status_cleanup_put_back: { offer: () => ({ shown: { keys: offers.shift()! } }), press: () => told.shift()! },
    });
    await act(() => pressCleanup(REPOSITORY));
    await act(() => putBackRemoved());
    expect(statuses()).toEqual([status, 'putBack']);
    expect(canPutBack(shown())).toBe(true);
    await act(() => putBackRemoved());
    expect(statuses()).toEqual(['putBack', 'putBack']);
    expect(canPutBack(shown())).toBe(false);
  });

  it('says unknown of a Put back whose answer was lost', async () => {
    rust({
      ...removal(() => [removed, removed]),
      work_status_cleanup_put_back: { offer: () => ({ shown: { keys } }), press: () => Promise.reject(new Error('lost')) },
    });
    await act(() => pressCleanup(REPOSITORY));
    await act(() => putBackRemoved());
    expect(statuses()).toEqual(['leftUnknown', 'leftUnknown']);
    expect(shown().putBack).toBe('done');
  });
});
