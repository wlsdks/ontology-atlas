import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { fakeConnectorsVault } from '@/tests/helpers/fake-connectors-vault';
import { waitFor } from '@/tests/helpers/wait-for';
import { allowConnector } from '@/shared/lib/connectors/connector-consent';
import { createVaultFileConnectorStore } from '@/shared/lib/connectors/connector-store';

import { useFolderServices } from './use-folder-services';

const FOLDER = '/Users/probe/services';
const vault = vi.hoisted(() => ({ status: 'loaded', handle: null as unknown }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => vault }));
vi.mock('@/shared/lib/vault-folder/told-record', async () => (await import('@/tests/helpers/fake-connectors-vault')).toldFromFakeVault);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-connectors-change', async () => (await import('@/tests/helpers/fake-connectors-vault')).changedInFakeVault);

const server = (id: string, enabled: boolean) => ({ id, name: id, transport: 'stdio' as const, command: `/bin/${id}`, args: [], env: [], headers: [], enabled });

beforeEach(() => window.localStorage.clear());

it('offers what can run here at each visit, so a server added and allowed since the last one too', async () => {
  const { handle } = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [server('waits', true), server('rests', false)] }), FOLDER);
  vault.handle = handle;
  const before = renderHook(() => useFolderServices());
  expect(before.result.current).toEqual({ status: 'reading' });
  await waitFor(() => expect(before.result.current).toEqual({
    status: 'read', rows: [{ id: 'waits', name: 'waits', here: 'waiting' }, { id: 'rests', name: 'rests', here: 'off' }],
  }));
  before.unmount();

  const { connectors } = await createVaultFileConnectorStore(handle).upsert(server('new', true));
  allowConnector(FOLDER, connectors.at(-1)!);
  const after = renderHook(() => useFolderServices());
  await waitFor(() => expect(after.result.current).toMatchObject({ status: 'read' }));
  expect(after.result.current).toMatchObject({ rows: [{ here: 'waiting' }, { here: 'off' }, { id: 'new', here: 'on' }] });
});
