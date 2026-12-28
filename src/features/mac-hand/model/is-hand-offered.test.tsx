import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn<(name: string, input?: unknown) => Promise<unknown>>());
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke, Channel: class {} }));

describe('useHandOffer', () => {
  beforeEach(() => {
    vi.resetModules();
    invoke.mockReset();
  });

  it('is unknown until Rust answers, asks once for every reader, and never opens what the person picked', async () => {
    invoke.mockResolvedValue(true);
    const { useHandOffer, isHandOffered } = await import('./is-hand-offered');
    const rail = renderHook(() => useHandOffer());
    const keys = renderHook(() => useHandOffer());
    expect(rail.result.current).toBeNull();
    await waitFor(() => expect(rail.result.current).toBe(true));
    expect(keys.result.current).toBe(true);
    expect(isHandOffered()).toBe(true);
    expect(invoke.mock.calls.map(([name]) => name)).toEqual(['hand_is_offered']);
  });

  it('asks again when the next reader comes after an ask that failed', async () => {
    invoke.mockRejectedValueOnce(new Error('no bridge')).mockResolvedValue(false);
    const { useHandOffer } = await import('./is-hand-offered');
    renderHook(() => useHandOffer());
    await act(async () => {});
    const { result } = renderHook(() => useHandOffer());
    await waitFor(() => expect(result.current).toBe(false));
  });
});
