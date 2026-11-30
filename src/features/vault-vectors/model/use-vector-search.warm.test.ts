import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OFF_VECTOR_STATUS, type VectorStatus } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';

const native = vi.hoisted(() => ({ warm: vi.fn(async () => undefined) }));
vi.mock('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors')>()),
  warmVectors: native.warm,
}));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({ vaultIndexPreference: { use: () => 'on' } }));
vi.mock('@/shared/lib/vault-folder/vault-vectors/vault-vector-source', () => ({ vaultVectorSource: { use: () => ({ source: { kind: 'builtin' }, paused: false }) } }));
vi.mock('./vector-store', () => {
  const ready = { phase: 'ready', filesDone: 40, filesTotal: 40 } as Partial<VectorStatus>;
  return { useVectorStatusOf: (_root: string, select: (status: VectorStatus) => unknown) => select({ ...OFF_VECTOR_STATUS, ...ready } as VectorStatus), afterJob: vi.fn(), readStatusAgain: vi.fn() };
});

import { useVectorSearch } from './use-vector-search';

it('warms the model once per folder while the desk stays shown, and again after it was hidden', () => {
  const view = renderHook(({ visible }) => useVectorSearch('/vault', 40, visible), { initialProps: { visible: true } });
  view.result.current.warm();
  view.result.current.warm();
  expect(native.warm).toHaveBeenCalledExactlyOnceWith({ kind: 'builtin' });
  view.rerender({ visible: false });
  view.rerender({ visible: true });
  view.result.current.warm();
  expect(native.warm).toHaveBeenCalledTimes(2);
});
