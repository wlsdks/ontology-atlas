import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useMutedAgentNotificationKinds, writeMutedAgentNotificationKinds } from './agent-activity-preferences';

afterEach(() => window.localStorage.clear());

describe('muted kinds of the notification inbox', () => {
  it('update their readers live and hand them one object until the choice changes', () => {
    const { result } = renderHook(() => useMutedAgentNotificationKinds());
    const first = result.current;
    act(() => writeMutedAgentNotificationKinds(new Set()));
    expect([...result.current]).toEqual([]);
    act(() => writeMutedAgentNotificationKinds(new Set(['write'])));
    expect(result.current).not.toBe(first);
    const muted = result.current;
    act(() => window.dispatchEvent(new Event('storage')));
    expect(result.current).toBe(muted);
  });
});
