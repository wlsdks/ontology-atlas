import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

const vault = vi.hoisted(() => ({ readListedPictures: vi.fn() }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultActions: () => vault }));

import { IDLE_PICTURES_START_MS, useIdleFolderPictures } from './use-idle-folder-pictures';

type Request = { signal: AbortSignal; readable: (record: LocalFsHandleRecord) => boolean; first: () => string | null };

function renderIdle(props: { ready?: boolean; busy?: boolean; activePath?: string | null } = {}) {
  const list = document.createElement('div');
  const row = document.createElement('button');
  list.append(row);
  document.body.append(list);
  const outside = document.createElement('button');
  document.body.append(outside);
  const hook = renderHook((current: { ready: boolean; busy: boolean; activePath: string | null }) =>
    useIdleFolderPictures({ listRef: { current: list }, readablePaths: new Set(['/ready']), ...current }),
  { initialProps: { ready: true, busy: false, activePath: '/ready', ...props } });
  return { ...hook, row, outside };
}

function lastRequest(): Request {
  return vault.readListedPictures.mock.calls.at(-1)![0] as Request;
}

beforeEach(() => {
  vi.useFakeTimers();
  vault.readListedPictures.mockReset();
  vault.readListedPictures.mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('useIdleFolderPictures', () => {
  it('starts once the door has rested, reading only rows that answered as ready, the stage folder first', async () => {
    renderIdle();
    expect(vault.readListedPictures).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS));

    expect(vault.readListedPictures).toHaveBeenCalledTimes(1);
    const request = lastRequest();
    expect(request.first()).toBe('/ready');
    expect(request.readable({ desktopRootPath: '/ready' } as LocalFsHandleRecord)).toBe(true);
    expect(request.readable({ desktopRootPath: '/ungranted' } as LocalFsHandleRecord)).toBe(false);
  });

  it('waits for the rows to answer before starting', async () => {
    renderIdle({ ready: false });
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS * 2));
    expect(vault.readListedPictures).not.toHaveBeenCalled();
  });

  it('keeps reading while the person points with arrow keys or presses inside the list', async () => {
    const { row } = renderIdle();
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      row.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });

    expect(lastRequest().signal.aborted).toBe(false);
  });

  it.each([
    ['a key that acts', (_outside: HTMLElement) => window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }))],
    ['a press outside the list', (outside: HTMLElement) => outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
  ])('stops for good on %s', async (_case, actOn) => {
    const { outside } = renderIdle();
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS));

    act(() => actOn(outside));
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS * 3));

    expect(lastRequest().signal.aborted).toBe(true);
    expect(vault.readListedPictures).toHaveBeenCalledTimes(1);
  });

  it('stops when a folder starts opening and does not resume after', async () => {
    const { rerender } = renderIdle();
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS));

    rerender({ ready: true, busy: true, activePath: '/ready' });
    rerender({ ready: true, busy: false, activePath: '/ready' });
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS * 3));

    expect(lastRequest().signal.aborted).toBe(true);
    expect(vault.readListedPictures).toHaveBeenCalledTimes(1);
  });

  it('stops when the door leaves', async () => {
    const { unmount } = renderIdle();
    await act(async () => vi.advanceTimersByTime(IDLE_PICTURES_START_MS));

    unmount();

    expect(lastRequest().signal.aborted).toBe(true);
  });
});
