import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const samples = vi.hoisted(() => ({
  state: vi.fn(() => 'failed'),
  peek: vi.fn((): unknown => null),
  subscribe: vi.fn(() => () => undefined),
  load: vi.fn(async () => null),
  retry: vi.fn(async () => null),
}));

const layouts = vi.hoisted(() => ({
  load: vi.fn(async (): Promise<unknown> => ({ format: 1 })),
  refuse: null as null | (() => void),
}));

vi.mock('use-intl', () => ({ useLocale: () => 'ko' }));
vi.mock('@/entities/docs-vault', () => ({ bundledSamples: samples, deriveOntologyFromVault: vi.fn(() => ({ nodes: [], edges: [] })) }));
vi.mock('../lib/sample-map-graph', () => ({ buildSampleMapGraph: vi.fn(() => ({ nodes: [], edges: [] })) }));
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
  samples.state.mockImplementation(() => 'failed');
  samples.peek.mockImplementation(() => null);
  layouts.load.mockImplementation(async () => ({ format: 1 }));
  layouts.refuse = null;
});

describe('useSampleMap', () => {
  it('asks for the sample and its positions in the reader language, so a Korean reader gets the Korean overlay', async () => {
    const { result } = renderHook(() => useSampleMap());

    expect(samples.load).toHaveBeenCalledWith('storefront', 'ko');
    expect(samples.state).toHaveBeenCalledWith('storefront', 'ko');
    expect(layouts.load).toHaveBeenCalledWith('ko');
    expect(result.current.status).toBe('failed');
    await act(async () => {
      if (result.current.status === 'failed') result.current.retry();
    });
    expect(samples.retry).toHaveBeenCalledWith('storefront', 'ko');
  });

  it('draws only once the sample and its positions have both arrived, with the positions as the layout', async () => {
    samples.state.mockImplementation(() => 'ready');
    samples.peek.mockImplementation(() => ({ manifest: {} }));
    let arrive: (file: unknown) => void = () => undefined;
    layouts.load.mockImplementation(() => new Promise((resolve) => (arrive = resolve)));
    const { result } = renderHook(() => useSampleMap());

    expect(result.current.status).toBe('loading');
    await act(async () => arrive({ format: 1 }));
    expect(result.current.status).toBe('ready');
    expect(result.current.status === 'ready' && typeof result.current.layout).toBe('function');
  });

  it('says the sample did not load when its positions fail twice, or do not answer the drawn sample', async () => {
    samples.state.mockImplementation(() => 'ready');
    samples.peek.mockImplementation(() => ({ manifest: {} }));
    const ready = renderHook(() => useSampleMap());
    await waitFor(() => expect(ready.result.current.status).toBe('ready'));
    act(() => layouts.refuse?.());
    expect(ready.result.current.status).toBe('failed');

    vi.useFakeTimers();
    try {
      layouts.load.mockImplementation(async () => {
        throw new Error('dropped connection');
      });
      const lost = renderHook(() => useSampleMap());
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(layouts.load).toHaveBeenCalledTimes(3);
      expect(lost.result.current.status).toBe('failed');
    } finally {
      vi.useRealTimers();
    }
  });
});
