import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useConnectionConsent } from './use-connection-consent';

describe('useConnectionConsent', () => {
  it('asks again for every newly chosen connection, and switching back carries nothing over', () => {
    const { result, rerender } = renderHook(({ connection }) => useConnectionConsent(connection), {
      initialProps: { connection: 'key:anthropic' as string | null },
    });
    expect(result.current.accepted).toBe(false);
    act(() => result.current.accept('key:anthropic'));
    expect(result.current.accepted).toBe(true);

    rerender({ connection: 'local:127.0.0.1:11434:llama3.2' });
    expect(result.current.accepted).toBe(false);
    rerender({ connection: 'key:anthropic' });
    expect(result.current.accepted).toBe(false);

    act(() => result.current.accept('key:anthropic'));
    rerender({ connection: null });
    rerender({ connection: 'key:anthropic' });
    expect(result.current.accepted).toBe(false);
  });

  it('ignores an acceptance pressed for a connection that is no longer the chosen one', () => {
    const { result, rerender } = renderHook(({ connection }) => useConnectionConsent(connection), {
      initialProps: { connection: 'key:anthropic' as string | null },
    });
    const acceptShownSheet = result.current.accept;
    rerender({ connection: 'key:openai' });
    act(() => acceptShownSheet('key:anthropic'));
    expect(result.current.accepted).toBe(false);
  });
});
