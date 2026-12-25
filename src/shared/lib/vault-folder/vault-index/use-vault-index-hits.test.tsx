import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const index = vi.hoisted(() => ({
  search: vi.fn(),
  status: vi.fn(),
  listener: null as null | ((update: VaultIndexUpdate) => void),
}));
vi.mock('@/shared/lib/preferences/vault-index-preference', () => ({ vaultIndexPreference: { use: () => 'on' } }));
vi.mock('./tauri-vault-index', () => ({
  onVaultIndexUpdated: (listener: (update: VaultIndexUpdate) => void) => {
    index.listener = listener;
    return Promise.resolve(() => {
      index.listener = null;
    });
  },
  searchVaultIndex: index.search,
  vaultIndexStatus: index.status,
}));

import type { VaultIndexStatus, VaultIndexUpdate } from './tauri-vault-index';
import { useVaultIndexHits } from './use-vault-index-hits';

const ABSENT: VaultIndexStatus = { state: 'absent', indexed: 0, total: 0, sizeBytes: 0, allBytes: 0, vaults: 0 };
const render = (query: string, rootPath: string | null = '/vault') =>
  renderHook((props: { query: string }) => useVaultIndexHits({ rootPath, query: props.query, limit: 5 }), { initialProps: { query } });

describe('whether the index has answered the query as typed', () => {
  beforeEach(() => {
    index.search.mockReset();
    index.status.mockReset().mockResolvedValue(null);
  });

  it('settles on the answer, and unsettles as soon as the query changes', async () => {
    let answer = (_value: unknown) => {};
    index.search.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const { result, rerender } = render('ribbon');
    await waitFor(() => expect(index.search).toHaveBeenCalledTimes(1));
    expect(result.current.text).toEqual({ kind: 'asking' });

    await act(async () => answer({ hits: [{ path: 'a.md', rank: 0 }], status: { ...ABSENT, state: 'ready' } }));
    expect(result.current).toMatchObject({ text: { kind: 'answered', index: 'ready' }, hits: [{ path: 'a.md', rank: 0 }] });

    rerender({ query: 'ribbons' });
    expect(result.current.text).toEqual({ kind: 'asking' });
  });

  it('tells a refusal from an empty answer, and asks again on request', async () => {
    index.search.mockResolvedValueOnce({ hits: [{ path: 'a.md', rank: 0 }], status: ABSENT }).mockRejectedValueOnce(new Error('unavailable'));
    const { result, rerender } = render('ribbon');
    await waitFor(() => expect(result.current.text).toEqual({ kind: 'answered', index: 'absent' }));
    rerender({ query: 'ribbons' });
    await waitFor(() => expect(result.current.text).toEqual({ kind: 'refused' }));
    expect(result.current.hits, 'the hits of the query before').toBeUndefined();

    index.search.mockResolvedValue({ hits: [], status: { ...ABSENT, state: 'ready' } });
    act(() => result.current.askAgain());
    await waitFor(() => expect(result.current.text).toEqual({ kind: 'answered', index: 'ready' }));
  });

  it('waits for nothing with no folder or no query', () => {
    expect(render('ribbon', null).result.current.text).toEqual({ kind: 'not-asked' });
    expect(render('  ').result.current.text).toEqual({ kind: 'not-asked' });
  });
});

const send = (update: VaultIndexUpdate) => act(() => index.listener?.(update));

describe('the index status a screen shows', () => {
  beforeEach(() => {
    index.search.mockReset().mockResolvedValue({ hits: [], status: ABSENT });
    index.status.mockReset().mockResolvedValue(ABSENT);
  });
  afterEach(() => vi.useRealTimers());

  it('reads an absent index once, and takes every later status from the updates for its folder', async () => {
    vi.useFakeTimers();
    const { result } = render('');
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.status?.state).toBe('absent');

    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    const building = { ...ABSENT, state: 'building' as const, indexed: 40, total: 900 };
    send({ rootPath: '/vault', status: building, changed: false });
    expect(result.current.status).toEqual(building);
    send({ rootPath: '/another-vault', status: ABSENT, changed: false });
    expect(result.current.status).toEqual(building);
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(index.status).toHaveBeenCalledTimes(1);
  });

  it('asks the open query again after a pass that changed rows, and not after one that only moved', async () => {
    vi.useFakeTimers();
    const ready = { ...ABSENT, state: 'ready' as const, indexed: 900, total: 900, sizeBytes: 10 };
    index.status.mockResolvedValue(ready);
    index.search.mockResolvedValue({ hits: [], status: ready });
    render('ribbon');
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(index.search).toHaveBeenCalledTimes(1);

    send({ rootPath: '/vault', status: { ...ready, sizeBytes: 12 }, changed: false });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(index.search).toHaveBeenCalledTimes(1);

    send({ rootPath: '/vault', status: { ...ready, sizeBytes: 14 }, changed: true });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(index.search).toHaveBeenCalledTimes(2);
  });
});
