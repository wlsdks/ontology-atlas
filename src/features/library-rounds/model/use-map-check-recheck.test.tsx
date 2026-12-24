import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { MapCheckReading } from '@/entities/library-round';

import { useMapCheckRecheck } from './use-map-check-recheck';

const finished: MapCheckReading = {
  status: 'ok',
  check: {
    v: 1, id: 'm1', endedAt: '2026-12-17T03:00:02.000Z', branch: 'main', otherBranch: null, concepts: 1, compared: 1, notDated: 0, leftOut: [], partlyListed: false,
    hasCode: true, totalFindings: 0, tooMany: false, isFirst: false, newKnown: true, findings: [],
  },
};

it('reads the file when asked, again when a check finishes, and never shows another folder its findings', async () => {
  const first = vi.fn(async (): Promise<MapCheckReading> => finished);
  const { result, rerender } = renderHook((source: Parameters<typeof useMapCheckRecheck>[0]) => useMapCheckRecheck(source), {
    initialProps: { readFinished: first as () => Promise<MapCheckReading>, finishedId: 'm1' as string | null },
  });
  expect(result.current.state).toBe('reading');
  await act(async () => {});
  expect(result.current.state).toBe('ready');
  rerender({ readFinished: first, finishedId: 'm1' });
  expect(first).toHaveBeenCalledTimes(1);
  rerender({ readFinished: first, finishedId: 'm2' });
  expect(result.current.state).toBe('ready');
  await act(async () => {});
  expect(first).toHaveBeenCalledTimes(2);
  rerender({ readFinished: async () => ({ status: 'none' as const }), finishedId: null });
  expect(result.current.state).toBe('reading');
  await act(async () => {});
  expect(result.current.state).toBe('none');
});
