import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CleanupPlan } from '@/shared/contract/work-status';
import type { Became, Step } from '@/shared/lib/atlas-client/act';
import { invokeOf, type ActFakes } from '@/tests/helpers/fake-operations';

import { canPutBack, cleanupPlanSeen, closeCleanupDialog, confirmCleanup, hideCleanup, pressCleanup, putBackRemoved, useCleanup } from './cleanup-run';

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
const items = ['one', 'two'].map(name => ({ key: `branch:${name}`, branch: name, sha: 'abc1234', worktree: name, place: `trees/${name}`, lastCommitAt: null }));
const plan: CleanupPlan = { baseBranch: 'main', fetch: 'fetched', fetchedAt: null, remove: items, kept: [] };
const removed: Removed = { kind: 'done', did: { left: 'nothing', freeBeforeBytes: 10, freeAfterBytes: 20 } };
const back = (did: 'whole' | 'settings-stopped'): PutBack => ({ kind: 'done', did });
const keys = items.map(item => item.key).reverse();

function rust(fakes: ActFakes) {
  native.invoke.mockImplementation(invokeOf(fakes));
}
const asked = (name: string, ask: string) => native.invoke.mock.calls.filter(([command, sent]) => command === name && (sent as { ask: string }).ask === ask).length;
const removal = (press: () => Removed[] | Promise<Removed[]>): ActFakes => ({ work_status_cleanup: { offer: () => ({ shown: plan }), press } });
const shown = () => renderHook(() => useCleanup()).result.current;
const statuses = () => shown().rows.map(row => row.status);

beforeEach(() => {
  native.invoke.mockReset();
  cleanupPlanSeen.write('seen');
});
afterEach(() => act(() => closeCleanupDialog()));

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

  it('says why a whole press was refused', async () => {
    rust({ work_status_cleanup: { offer: () => ({ shown: plan }), press: () => ({ refused: { code: 'offer-expired', class: 'changed', retry: { kind: 'never' } } }) } });
    await act(() => pressCleanup(REPOSITORY));
    expect(shown()).toMatchObject({ phase: 'failed', failure: 'offer-expired' });
  });

  it('offers Put back again until every row is back whole', async () => {
    const told: PutBack[][] = [[back('whole'), back('settings-stopped')], [back('whole')]];
    const offers = [keys, [items[0]!.key]];
    rust({
      ...removal(() => [removed, removed]),
      work_status_cleanup_put_back: { offer: () => ({ shown: { keys: offers.shift()! } }), press: () => told.shift()! },
    });
    await act(() => pressCleanup(REPOSITORY));
    await act(() => putBackRemoved());
    expect(statuses()).toEqual(['settingsStopped', 'putBack']);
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
