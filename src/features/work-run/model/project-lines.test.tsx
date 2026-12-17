import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const widestMappedShare = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record', () => ({ widestMappedShare }));

import { waitFor } from '../../../../tests/helpers/wait-for';
import { askWidestMappedShare, mappingFiguresOf } from '../../../../tests/helpers/mapped-share-program';
import { useWidestProjectLine, widestProjectLine, type ProjectCounts } from './project-lines';

const figures = await mappingFiguresOf(150, 120);
const line = (project: string, abilitiesUncovered: number | null, abilitiesTotal = 150): ProjectCounts => ({
  project,
  counts: abilitiesUncovered === null ? null : { abilitiesUncovered, abilitiesTotal },
});

beforeEach(() => {
  widestMappedShare.mockReset().mockImplementation(askWidestMappedShare);
});

describe('the project line a run and the chip read', () => {
  it('is the one with the most abilities off the map, never a sum of several', async () => {
    await expect(widestProjectLine([line('billing', 30, 120), line('empty', null), line('loans', 90)]))
      .resolves.toEqual({ project: 'loans', figures: figures(90) });
  });

  it('asks once for counts two surfaces hold, and nothing when no note counts', async () => {
    await Promise.all([widestProjectLine([line('a', 5)]), widestProjectLine([line('a', 5)])]);
    await expect(widestProjectLine([line('a', null)])).resolves.toBeNull();
    expect(widestMappedShare).toHaveBeenCalledTimes(1);
  });

  it('asks again after a failure', async () => {
    widestMappedShare.mockRejectedValueOnce(new Error('gone'));
    await expect(widestProjectLine([line('a', 6)])).rejects.toThrow('gone');
    await expect(widestProjectLine([line('a', 6)])).resolves.toEqual({ project: 'a', figures: figures(6) });
  });
});

describe('the line at rest', () => {
  it('keeps the line shown until new counts are read, and says nothing of another folder\'s', async () => {
    const shown: unknown[] = [];
    const props = (folder: string, uncovered: number | null) => ({ folder, lines: [line('a', uncovered)] });
    const { result, rerender } = renderHook(({ folder, lines }) => {
      const read = useWidestProjectLine(folder, lines);
      shown.push(read && read.figures.share.percent);
      return read;
    }, { initialProps: props('/one', 75) });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current?.figures).toEqual(figures(75)));

    shown.length = 0;
    rerender(props('/one', 60));
    await waitFor(() => expect(result.current?.figures).toEqual(figures(60)));
    expect(new Set(shown)).toEqual(new Set([50, 60]));

    rerender(props('/two', 30));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current?.figures).toEqual(figures(30)));
    act(() => rerender(props('/two', null)));
    expect(result.current).toBeNull();
  });
});
