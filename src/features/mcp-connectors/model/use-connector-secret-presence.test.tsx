import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';

import { useConnectorSecretPresence } from './use-connector-secret-presence';

interface Asked {
  ref: string;
  answer: (stored: boolean) => Promise<void>;
}

const keychain = vi.hoisted(() => ({ asked: [] as Asked[], changed: () => {} }));
vi.mock('@/shared/lib/connectors/tauri-connector-secrets', () => ({
  connectorSecretStatus: (ref: string) => new Promise((resolve) => {
    keychain.asked.push({ ref, answer: (stored) => act(async () => resolve({ secretRef: ref, stored, last4: null })) });
  }),
  subscribeConnectorSecretChange: (handler: () => void) => {
    keychain.changed = handler;
    return () => {};
  },
}));

const REF = 'connector:c1:TOKEN';
const notion: ConnectorRecord = {
  id: 'c1', name: 'notion', transport: 'stdio', command: '/bin/notion', args: [], env: [{ name: 'TOKEN', secretRef: REF }], headers: [], enabled: false,
};
const WITH_TOKEN = [notion];
const WITHOUT_TOKEN = [{ ...notion, env: [] }];

beforeEach(() => { keychain.asked = []; });

describe('what the keychain says of a server’s token', () => {
  it('keeps the newest question’s answer when an older one is answered after it', async () => {
    const { result } = renderHook(() => useConnectorSecretPresence(WITH_TOKEN));
    act(() => keychain.changed());
    const [beforeTheSave, afterIt] = keychain.asked;
    await afterIt!.answer(true);
    await beforeTheSave!.answer(false);
    expect(result.current.get(REF)).toBe('stored');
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
