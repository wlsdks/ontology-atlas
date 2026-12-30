import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { BuildOutputRead } from '@/shared/contract/work-status';
import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { clearOther, diskNow, freeOnceSettled, pressClear, pressStop, rereadWorktrees, useDiskRun } from './disk-run';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true, Channel: class {} }));

const answers = buildOutputAnswers();
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1000));

it('names the clear it began in a stop, before Rust reads it as clearing and once the screen is left, and never that of the rule', async () => {
  const stopped: unknown[] = [];
  let end = () => {};
  const told: BuildOutputRead = { ...answers.somethingToClear, clearing: { phase: 'clearing', step: 'whole-profile', clearId: 'of-the-rule' } };
  let isClearing = false;
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => (isClearing ? told : answers.somethingToClear),
    build_output_clear: { offer: () => ({ shown: { worktreeIds: [], clearId: 'mine' } }), press: () => new Promise<[]>((over) => { end = () => over([]); }) },
    build_output_stop: ({ clearId }) => {
      stopped.push(clearId);
      return null;
    },
  }));
  const { result, unmount } = renderHook(() => useDiskRun('/shop', true));
  await seconds(1);
  await act(async () => void pressClear('whole-profile'));
  isClearing = true;
  unmount();
  await act(async () => void pressStop());
  await seconds(5);
  expect(stopped).toEqual(['mine']);
  expect(diskNow(result.current)?.clearing?.phase).toBe('clearing');
  await act(async () => end());
  await seconds(1);
});

it('ends every clear under way at one Stop, that of another repository too', async () => {
  const stopped: unknown[] = [];
  const ends: (() => void)[] = [];
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => answers.somethingToClear,
    build_output_clear: { offer: ({ repositoryPath }) => ({ shown: { worktreeIds: [], clearId: `of ${repositoryPath}` } }), press: () => new Promise<[]>((over) => { ends.push(() => over([])); }) },
    build_output_stop: ({ clearId }) => {
      stopped.push(clearId);
      return null;
    },
  }));
  renderHook(() => useDiskRun('/here', true));
  await seconds(1);
  await act(async () => void clearOther('/there', 'reading', () => {}));
  await act(async () => void pressClear('incremental'));
  await act(async () => void pressStop());
  expect(stopped).toEqual(['of /there', 'of /here']);
  await act(async () => ends.forEach((end) => end()));
  await seconds(1);
});

it('stops a clear it did not begin by the name the read gives it', async () => {
  const stopped: unknown[] = [];
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => answers.clearing,
    build_output_stop: ({ clearId }) => {
      stopped.push(clearId);
      return null;
    },
  }));
  renderHook(() => useDiskRun('/before-reload', true));
  await seconds(1);
  await act(async () => void pressStop());
  expect(stopped).toEqual(['clear']);
});

const UNKNOWN = { code: 'build-output-reading-unknown', class: 'changed', retry: { kind: 'never' } } as const;

it('names the reading of the worktrees shown through later readings, and shows none of its sizes once Rust knows it no more', async () => {
  const worktrees = [{ worktreeId: 'one', heldBytes: 9, nodeModulesBytes: 0, wholeProfileBytes: 5, stayingOutputBytes: 0, outputStays: null }];
  let told: BuildOutputRead = { ...answers.somethingToClear, figure: { ...answers.somethingToClear.figure!, worktrees, readingId: 'of-worktrees' } };
  const named: unknown[] = [];
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => told,
    build_output_clear: { offer: ({ readingId }) => {
      named.push(readingId);
      return { refused: UNKNOWN };
    }, press: () => [] },
  }));
  const { result } = renderHook(() => useDiskRun('/seen', true, 'worktrees'));
  await seconds(1);
  told = answers.somethingToClear;
  await seconds(61);
  expect(result.current.worktreesReadingId).toBe('of-worktrees');
  await act(async () => {
    const came = pressClear('whole-profile', { root: '/seen', readingId: result.current.worktreesReadingId!, worktreeIds: ['one'], onTurn: () => {} });
    expect((await came).came).toBe('changed');
  });
  expect(named).toEqual(['of-worktrees']);
  expect(result.current).toMatchObject({ worktrees: null, worktreesReadingId: null });
  await seconds(5);
  expect(named, 'a press is the person\'s alone').toHaveLength(1);
});

const FAILED = { code: 'atlas-defect', class: 'defect', retry: { kind: 'never' } } as const;

it('says that a refused clear failed, and leaves one whose answer was lost to what the read tells', async () => {
  const told = answers.endedWithNothingMore;
  const press = vi.fn(() => ({ refused: FAILED }));
  let isOffered = false;
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => told,
    build_output_clear: { offer: () => (isOffered ? { shown: { worktreeIds: [], clearId: 'lost' } } : { refused: FAILED }), press },
  }));
  const { result } = renderHook(() => useDiskRun('/lost', true));
  await seconds(1);
  await act(async () => void pressClear('incremental'));
  await seconds(5);
  expect(press).not.toHaveBeenCalled();
  expect(diskNow(result.current)?.lastClear?.ending).toEqual({ kind: 'failed' });

  isOffered = true;
  await act(async () => void pressClear('incremental'));
  await seconds(5);
  expect(press).toHaveBeenCalledTimes(1);
  expect(diskNow(result.current)?.lastClear).toEqual(told.lastClear);
});
it('goes on being read for the bar once the panel over it is closed', async () => {
  let told: BuildOutputRead = answers.clearing;
  native.invoke.mockImplementation(invokeOf({ build_output_read: () => told }));
  const bar = renderHook(() => useDiskRun('/both', true, 'space'));
  const panel = renderHook(() => useDiskRun('/both', true));
  await seconds(1);
  panel.unmount();
  told = answers.endedWithNothingMore;
  await seconds(2);
  expect(diskNow(bar.result.current)?.clearing).toBeNull();
});

it('asks for what each worktree holds where the last reading left it out, and keeps the last until the next has it', async () => {
  const worktrees = [{ worktreeId: 'one', heldBytes: 9, nodeModulesBytes: 0, wholeProfileBytes: 5, stayingOutputBytes: 0, outputStays: null }];
  const asked: boolean[] = [];
  let told: BuildOutputRead = { ...answers.somethingToClear, figure: { incrementalBytes: 0, wholeProfileBytes: 5, hasOutput: true, readAt: '', readingId: 'held', worktrees } };
  native.invoke.mockImplementation(invokeOf({
    build_output_read: ({ readsWorktrees }) => {
      asked.push(readsWorktrees === true);
      return told;
    },
  }));
  const { result, unmount } = renderHook(() => useDiskRun('/held', true, 'worktrees'));
  await seconds(0);
  expect(result.current.worktrees).toEqual(worktrees);
  told = answers.somethingToClear;
  await seconds(120);
  asked.length = 0;
  await seconds(2);
  expect(asked).toContain(true);
  expect(result.current.worktrees).toEqual(worktrees);
  unmount();
});

it('reads the worktrees again for a window that comes back only once that is five minutes old, or something changed', async () => {
  const asked: boolean[] = [];
  const read = () => ({ ...answers.somethingToClear, figure: { incrementalBytes: 0, wholeProfileBytes: 5, hasOutput: true, readAt: new Date().toISOString(), readingId: 'back', worktrees: [] } });
  let told = read();
  native.invoke.mockImplementation(invokeOf({
    build_output_read: ({ readsWorktrees }) => {
      asked.push(readsWorktrees === true);
      if (readsWorktrees) told = read();
      return told;
    },
  }));
  const comeBack = async () => {
    asked.length = 0;
    const { unmount } = renderHook(() => useDiskRun('/back', true, 'worktrees'));
    await seconds(1);
    unmount();
    return asked.includes(true);
  };
  expect(await comeBack()).toBe(true);
  await seconds(60);
  expect(await comeBack()).toBe(false);
  await seconds(5 * 60);
  expect(await comeBack()).toBe(true);
  await seconds(1);
  rereadWorktrees();
  expect(await comeBack()).toBe(true);
});

it('reads what is free with no screen open once the clear settled, and tells none where the disk does not answer', async () => {
  let told: BuildOutputRead = { ...answers.clearing, clearing: { phase: 'awaiting-space', step: 'whole-profile', clearId: 'clear' } };
  native.invoke.mockImplementation(invokeOf({ build_output_read: () => told }));
  let free: number | null | undefined;
  void freeOnceSettled('/left').then((bytes) => { free = bytes; });
  await seconds(5);
  expect(free).toBeUndefined();
  told = { ...answers.somethingToClear, freeBytes: 77 };
  await seconds(2);
  expect(free).toBe(77);
  native.invoke.mockImplementation(invokeOf({ build_output_read: () => ({ refused: FAILED }) }));
  await expect(freeOnceSettled('/left')).resolves.toBeNull();
});
