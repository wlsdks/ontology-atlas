import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { connectorSecretDelete, connectorSecretSet } from '@/shared/lib/connectors/tauri-connector-secrets';

import { useConnectorSecretPresence } from './use-connector-secret-presence';

interface Asked {
  ref: string;
  answer: (stored: boolean) => Promise<void>;
}

const keychain = vi.hoisted(() => ({ asked: [] as Asked[] }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({
  nativeInvoke: () => (command: string, { secretRef: ref }: { secretRef: string }) => (command === 'connector_secret_status'
    ? new Promise((resolve) => {
      keychain.asked.push({ ref, answer: (stored) => act(async () => resolve({ secretRef: ref, stored, last4: null })) });
    })
    : Promise.resolve({ secretRef: ref, stored: command === 'connector_secret_set', last4: null })),
}));

const REF = 'connector:c1:TOKEN';
const OTHER = 'connector:c2:TOKEN';
const notion: ConnectorRecord = {
  id: 'c1', name: 'notion', transport: 'stdio', command: '/bin/notion', args: [], env: [{ name: 'TOKEN', secretRef: REF }], headers: [], enabled: false,
};
const WITH_TOKEN = [notion];
const WITHOUT_TOKEN = [{ ...notion, env: [] }];
const TWO = [notion, { ...notion, id: 'c2', name: 'mail', env: [{ name: 'TOKEN', secretRef: OTHER }] }];

beforeEach(() => { keychain.asked = []; });

describe('what the keychain says of a server’s token', () => {
  it('keeps the newest question’s answer when an older one is answered after it', async () => {
    const { result } = renderHook(() => useConnectorSecretPresence(WITH_TOKEN));
    await act(() => connectorSecretSet(REF, 'value'));
    const [beforeTheSave, afterIt] = keychain.asked;
    await afterIt!.answer(true);
    await beforeTheSave!.answer(false);
    expect(result.current.get(REF)).toBe('stored');
  });

  it('forgets what it said of a token that was deleted while the keychain is asked again, and of no other', async () => {
    const { result } = renderHook(() => useConnectorSecretPresence(TWO));
    for (const { answer } of [...keychain.asked]) await answer(true);
    expect([...result.current]).toEqual([[REF, 'stored'], [OTHER, 'stored']]);
    await act(() => connectorSecretDelete(REF));
    expect([...result.current]).toEqual([[OTHER, 'stored']]);
    expect(keychain.asked.map(({ ref }) => ref)).toEqual([REF, OTHER, REF]);
  });

  it('counts the limit from the newest question, never calling its answer late by an older one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { result } = renderHook(() => useConnectorSecretPresence(TWO));
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      await act(() => connectorSecretSet(REF, 'value'));
      await act(() => connectorSecretSet(OTHER, 'value'));
      await keychain.asked[2]!.answer(true);
      await act(() => vi.advanceTimersByTimeAsync(4_999));
      expect([...result.current]).toEqual([[REF, 'stored']]);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect([...result.current]).toEqual([[REF, 'stored'], [OTHER, 'late']]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks again about a token that was taken away and named once more, and claims nothing until then', async () => {
    const { result, rerender } = renderHook(({ connectors }) => useConnectorSecretPresence(connectors), { initialProps: { connectors: WITH_TOKEN } });
    await keychain.asked[0]!.answer(true);
    expect(result.current.get(REF)).toBe('stored');
    rerender({ connectors: WITHOUT_TOKEN });
    rerender({ connectors: WITH_TOKEN });
    expect(result.current.has(REF)).toBe(false);
    await keychain.asked[1]!.answer(false);
    expect(result.current.get(REF)).toBe('missing');
  });
});
