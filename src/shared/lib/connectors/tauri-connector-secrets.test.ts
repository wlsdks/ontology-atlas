import { afterEach, describe, expect, it, vi } from 'vitest';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import {
  type ConnectorSecretStatus,
  connectorSecretDelete,
  connectorSecretRef,
  connectorSecretSet,
  connectorSecretStatus,
  subscribeConnectorSecretChange,
} from './tauri-connector-secrets';

afterEach(() => {
  tauriApiMock.runtimeAvailable = false;
  tauriApiMock.invoke.mockReset();
});

describe('connector secret bridge', () => {
  it('degrades honestly in a browser: null, with zero invokes', async () => {
    expect(await connectorSecretSet('connector:c1:NOTION_TOKEN', 'ntn_live')).toBeNull();
    expect(await connectorSecretStatus('connector:c1:NOTION_TOKEN')).toBeNull();
    expect(await connectorSecretDelete('connector:c1:NOTION_TOKEN')).toBeNull();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });

  it('passes the value down exactly once and never asks for it back', async () => {
    tauriApiMock.runtimeAvailable = true;
    const stored: ConnectorSecretStatus = {
      secretRef: 'connector:c1:NOTION_TOKEN',
      stored: true,
      last4: 'live',
    };
    tauriApiMock.invoke.mockResolvedValue(stored);
    expect(await connectorSecretSet('connector:c1:NOTION_TOKEN', 'ntn_live')).toEqual(stored);
    // Only `connector_secret_set` ever carries a secret argument. There is no reader wrapper in
    // this module at all, because Rust exposes no command that returns a stored value.
    expect(tauriApiMock.invoke.mock.calls).toEqual([
      ['connector_secret_set', { secretRef: 'connector:c1:NOTION_TOKEN', secret: 'ntn_live' }],
    ]);
    expect(Object.keys(await import('./tauri-connector-secrets'))).not.toContain(
      'connectorSecretGet',
    );
  });

  it('keys the keychain by the record id, so a rename does not orphan the token', () => {
    expect(connectorSecretRef('c1', 'NOTION_TOKEN')).toBe('connector:c1:NOTION_TOKEN');
  });

  it('announces which entry changed so a panel elsewhere re-reads it instead of going stale', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue({ secretRef: 'r', stored: true, last4: 'abcd' });
    const seen = vi.fn();
    const stop = subscribeConnectorSecretChange(seen);
    await connectorSecretSet('connector:c1:NOTION_TOKEN', 'ntn_live');
    await connectorSecretDelete('connector:c2:MAIL_TOKEN');
    expect(seen.mock.calls).toEqual([['connector:c1:NOTION_TOKEN'], ['connector:c2:MAIL_TOKEN']]);
    stop();
    await connectorSecretSet('connector:c1:NOTION_TOKEN', 'ntn_live');
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
