import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useHarnessScopes } from './use-harness-scopes';

const bridge = vi.hoisted(() => ({ pick: vi.fn() }));

vi.mock('@/features/harness-report', () => ({ resolveSourceBinding: async () => null }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: () => null }));
vi.mock('@/shared/lib/harness-scopes/tauri-harness-scopes', () => ({
  pickHarnessScopeFile: bridge.pick,
  readHarnessScopes: async () => null,
}));

describe('useHarnessScopes', () => {
  it('answers a pick the app refused as a file that could not be opened, not as no pick', async () => {
    bridge.pick.mockRejectedValue(new Error('dialog refused'));
    const { result } = renderHook(() => useHarnessScopes(null, [], 0));
    await act(() => result.current.pick('Pick a settings file'));
    expect(result.current.lastPick).toEqual({ outcome: 'refused', reason: 'unreadable', path: '' });
  });
});
