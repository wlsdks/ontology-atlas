import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const graphs = vi.hoisted(() => ({ load: vi.fn(async (): Promise<unknown> => ({})) }));
const layouts = vi.hoisted(() => ({
  load: vi.fn(async (): Promise<unknown> => ({ format: 1 })),
  refuse: null as null | (() => void),
}));

vi.mock('use-intl', () => ({ useLocale: () => 'ko' }));
vi.mock('../lib/graph/sample-graph-file', () => ({
  loadSampleGraph: graphs.load,
  sampleMapGraph: () => ({ nodes: [], edges: [], conceptById: new Map() }),
}));
vi.mock('../lib/layout/sample-flat-layout-source', () => ({
  loadSampleLayoutFile: layouts.load,
  createSampleFlatLayoutSource: (_file: unknown, _locale: string, onRefused: () => void) => {
    layouts.refuse = onRefused;
    return vi.fn();
  },
}));

import { useSampleMap } from './use-sample-map';

afterEach(() => {
  vi.clearAllMocks();
  graphs.load.mockImplementation(async () => ({}));
  layouts.load.mockImplementation(async () => ({ format: 1 }));
  layouts.refuse = null;
});

describe('useSampleMap', () => {
  it('asks for the graph and its positions in the reader language, so a Korean reader gets the Korean files', async () => {
    const { result } = renderHook(() => useSampleMap());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(graphs.load).toHaveBeenCalledWith('ko');
    expect(layouts.load).toHaveBeenCalledWith('ko');
  });

  it.each([['graph', graphs], ['positions', layouts]])('draws only once the %s file has arrived as well', async (_name, late) => {
    let arrive: (file: unknown) => void = () => undefined;
    late.load.mockImplementation(() => new Promise((resolve) => (arrive = resolve)));
    const { result } = renderHook(() => useSampleMap());

    await act(async () => undefined);
    expect(result.current.status).toBe('loading');
    await act(async () => arrive({ format: 1 }));
    expect(result.current.status).toBe('ready');
    expect(result.current.status === 'ready' && typeof result.current.layout).toBe('function');
  });

  it('says the sample did not load when its positions do not answer the drawn graph', async () => {
    const { result } = renderHook(() => useSampleMap());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => layouts.refuse?.());
    expect(result.current.status).toBe('failed');
  });

  it.each([['graph', graphs], ['positions', layouts]])('says the sample did not load when its %s file fails twice', async (_name, lost) => {
    vi.useFakeTimers();
    try {
      lost.load.mockImplementation(async () => {
        throw new Error('dropped connection');
      });
      const { result } = renderHook(() => useSampleMap());
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(lost.load).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('failed');
    } finally {
      vi.useRealTimers();
    }
  });
});
