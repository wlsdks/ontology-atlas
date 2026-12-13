import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const index = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('./tauri-vault-index', () => ({
  onVaultIndexUpdated: () => Promise.resolve(() => undefined),
  searchVaultIndex: index.search,
  vaultIndexPreference: { use: () => 'on' },
  vaultIndexStatus: () => Promise.resolve(null),
}));

import { useVaultIndexHits } from './use-vault-index-hits';

const render = (query: string, rootPath: string | null = '/vault') =>
  renderHook((props: { query: string }) => useVaultIndexHits({ rootPath, query: props.query, limit: 5 }), { initialProps: { query } });

describe('whether the index has answered the query as typed', () => {
  beforeEach(() => {
    index.search.mockReset();
  });

  it('settles on the answer, and unsettles as soon as the query changes', async () => {
    let answer = (_value: unknown) => {};
    index.search.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const { result, rerender } = render('ribbon');
    await waitFor(() => expect(index.search).toHaveBeenCalledTimes(1));
    expect(result.current.settling).toBe(true);

    await act(async () => answer({ hits: [{ path: 'a.md', rank: 0 }], status: null }));
    expect(result.current).toMatchObject({ settling: false, hits: [{ path: 'a.md', rank: 0 }] });

    rerender({ query: 'ribbons' });
    expect(result.current.settling).toBe(true);
  });

  it('settles when the index refuses, so a caller is never left waiting', async () => {
    index.search.mockRejectedValue(new Error('unavailable'));
    const { result } = render('ribbon');
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(result.current.hits).toBeUndefined();
  });

  it('waits for nothing with no folder or no query', () => {
    expect(render('ribbon', null).result.current.settling).toBe(false);
    expect(render('  ').result.current.settling).toBe(false);
  });
});
