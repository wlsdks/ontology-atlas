import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { VectorFound, VectorStatusEvent } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';

const events = vi.hoisted(() => ({ listener: null as ((event: VectorStatusEvent) => void) | null }));
vi.mock('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors', () => ({
  subscribeVectorStatus: (listener: (event: VectorStatusEvent) => void) => { events.listener = listener; return () => undefined; },
}));

import { noteSearchAnswer, useSearchFailure } from './search-failure';

const found = (state: VectorFound['state'], failure: VectorFound['failure'] = null): VectorFound => ({
  state, failure, hits: [], staleDropped: 0, filesReady: 40, filesTotal: 40, busy: false,
});

it('holds a runner that did not answer until a search answers or the folder sends its next status', () => {
  const view = renderHook(() => useSearchFailure('/vault'));
  act(() => noteSearchAnswer('/vault', found('failed', 'runnerDown')));
  expect(view.result.current).toBe('runnerDown');
  act(() => noteSearchAnswer('/vault', found('notReady')));
  expect(view.result.current, 'a search that was not ready says nothing of the runner').toBe('runnerDown');
  act(() => noteSearchAnswer('/vault', found('ok')));
  expect(view.result.current).toBeNull();

  act(() => noteSearchAnswer('/vault', found('failed', 'runnerDown')));
  act(() => events.listener?.({ rootPath: '/vault' } as VectorStatusEvent));
  expect(view.result.current).toBeNull();
});

it('leaves a failure the folder status already carries, such as a missing model, to that status', () => {
  const view = renderHook(() => useSearchFailure('/other'));
  act(() => noteSearchAnswer('/other', found('failed', 'modelGone')));
  expect(view.result.current).toBeNull();
});
