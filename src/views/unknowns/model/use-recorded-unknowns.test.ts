// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

const reader = vi.hoisted(() => ({ nativeRecordedUnknowns: vi.fn() }));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns', () => reader);

import { useRecordedUnknowns } from './use-recorded-unknowns';

const answer = { rows: [], documentsRead: 2, documentsUnreadable: 0 };

afterEach(() => reader.nativeRecordedUnknowns.mockReset());

describe('useRecordedUnknowns', () => {
  it('reports a read that fails as failed, never as a folder that records nothing', async () => {
    reader.nativeRecordedUnknowns.mockRejectedValue(new Error('the folder went away'));
    const { result } = renderHook(() => useRecordedUnknowns('/vault', 1));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.answer).toBeNull();
  });

  it('keeps the last answer on screen when a later read of the same folder fails', async () => {
    reader.nativeRecordedUnknowns.mockResolvedValueOnce(answer).mockRejectedValue(new Error('busy'));
    const { result, rerender } = renderHook(({ stamp }) => useRecordedUnknowns('/vault', stamp), { initialProps: { stamp: 1 } });
    await waitFor(() => expect(result.current.answer).toEqual(answer));
    rerender({ stamp: 2 });
    await waitFor(() => expect(reader.nativeRecordedUnknowns).toHaveBeenCalledTimes(2));
    expect(result.current.answer).toEqual(answer);
    expect(result.current.failed).toBe(false);
  });

  it('leaves the open folder\'s read alone when a read of the folder before it ends after the switch', async () => {
    const older = { rows: [{ slug: 'a', line: 1, statement: 'Old.', state: 'unread', paths: [] }], documentsRead: 1, documentsUnreadable: 0 };
    const newer = { rows: [{ slug: 'b', line: 1, statement: 'New.', state: 'unread', paths: [] }], documentsRead: 1, documentsUnreadable: 0 };
    let finishOldRead: (value: typeof older) => void = () => {};
    reader.nativeRecordedUnknowns.mockImplementation((root: string) =>
      root === '/old' ? new Promise((resolve) => { finishOldRead = resolve; }) : Promise.resolve(newer));
    const { result, rerender } = renderHook(({ root }) => useRecordedUnknowns(root, 1), { initialProps: { root: '/old' } });
    const oldReadNow = result.current.readNow;
    const lateRead = oldReadNow();
    rerender({ root: '/new' });
    await waitFor(() => expect(result.current.answer).toEqual(newer));
    finishOldRead(older);
    expect(await lateRead).toBeNull();
    expect(result.current.answer).toEqual(newer);
  });

  it('reads nothing while not live, and once on turning live only if the folder moved meanwhile', async () => {
    reader.nativeRecordedUnknowns.mockResolvedValue(answer);
    const { result, rerender } = renderHook(({ stamp, live }) => useRecordedUnknowns('/vault', stamp, live), { initialProps: { stamp: 1, live: true } });
    await waitFor(() => expect(result.current.answer).toEqual(answer));
    rerender({ stamp: 1, live: false });
    rerender({ stamp: 1, live: true });
    rerender({ stamp: 2, live: false });
    rerender({ stamp: 3, live: false });
    expect(reader.nativeRecordedUnknowns).toHaveBeenCalledTimes(1);
    expect(result.current.answer).toEqual(answer);
    rerender({ stamp: 3, live: true });
    await waitFor(() => expect(reader.nativeRecordedUnknowns).toHaveBeenCalledTimes(2));
  });

  it('answers nothing recorded outside the installed app, which is not a failure', async () => {
    reader.nativeRecordedUnknowns.mockResolvedValue(null);
    const { result } = renderHook(() => useRecordedUnknowns('/vault', 1));
    await waitFor(() => expect(result.current.answer).toEqual({ rows: [], documentsRead: 0, documentsUnreadable: 0 }));
    expect(result.current.failed).toBe(false);
  });
});
