import { renderHook } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { expect, it, vi } from 'vitest';

import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';
import { waitFor } from '@/tests/helpers/wait-for';
import { usePeriodNarrative } from './use-period-narrative';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: async () => ({ inputByteLimit: 16_000, contextTokens: 32_768 }),
}));

const data = { sourceRoot: '/source', head: 'head', snapshot: 'receipt', status: 'measured' } as ChangeBriefing;

/**
 * A press on the plan's opener the moment `identity` is drawn: a layout effect runs inside that
 * commit, before its passive effects, as a click does when the scheduler yields between the two.
 */
function usePressedOnDraw({ identity, pressOnDraw }: { identity: string; pressOnDraw: boolean }) {
  const narrative = usePeriodNarrative({ data, period: 'period', sources: [], lookup: { status: 'measured', unchecked: 0, unlinked: 0 }, identity, connection: { baseUrl: 'http://localhost:11434', model: 'model' }, locale: 'en' });
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (!pressOnDraw || pressed.current) return;
    pressed.current = true;
    void narrative.prepare();
  });
  return narrative;
}

it('keeps a plan prepared under a new identity before the previous identity is cleaned up', async () => {
  const { result, rerender } = renderHook(usePressedOnDraw, { initialProps: { identity: 'before', pressOnDraw: false } });
  rerender({ identity: 'after', pressOnDraw: true });
  await waitFor(() => expect(result.current.busy).toBeNull());
  expect(result.current.preview?.key).toBe('after');
});
