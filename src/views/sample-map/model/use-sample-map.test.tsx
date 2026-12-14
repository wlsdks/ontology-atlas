import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const samples = vi.hoisted(() => ({
  state: vi.fn(() => 'failed'),
  peek: vi.fn(() => null),
  subscribe: vi.fn(() => () => undefined),
  load: vi.fn(async () => null),
  retry: vi.fn(async () => null),
}));

vi.mock('use-intl', () => ({ useLocale: () => 'ko' }));
vi.mock('@/entities/docs-vault', () => ({ bundledSamples: samples, deriveOntologyFromVault: vi.fn() }));

import { useSampleMap } from './use-sample-map';

afterEach(() => vi.clearAllMocks());

describe('useSampleMap', () => {
  it('asks for the sample in the reader language, so a Korean reader gets the Korean overlay', async () => {
    const { result } = renderHook(() => useSampleMap());

    expect(samples.load).toHaveBeenCalledWith('storefront', 'ko');
    expect(samples.state).toHaveBeenCalledWith('storefront', 'ko');
    expect(result.current.status).toBe('failed');
    await act(async () => {
      if (result.current.status === 'failed') result.current.retry();
    });
    expect(samples.retry).toHaveBeenCalledWith('storefront', 'ko');
  });
});
