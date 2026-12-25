import { beforeEach, expect, it, vi } from 'vitest';

import { fakeConnectorsVault } from '@/tests/helpers/fake-connectors-vault';
import { allowConnector } from '@/shared/lib/connectors/connector-consent';
import { createVaultFileConnectorStore } from '@/shared/lib/connectors/connector-store';

import { readVaultConnectors } from './read-vault-connectors';

vi.mock('@/shared/lib/vault-folder/told-record', async () => (await import('@/tests/helpers/fake-connectors-vault')).toldFromFakeVault);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-connectors-change', async () => (await import('@/tests/helpers/fake-connectors-vault')).changedInFakeVault);

beforeEach(() => window.localStorage.clear());

it('tells the row and the consent as they are at each asking', async () => {
  const folder = '/Users/probe/asked';
  const row = { id: 'c1', name: 'notion', transport: 'http', url: 'https://mcp.old.example/mcp', args: [], env: [], headers: [], enabled: true };
  const { handle } = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [row] }), folder);
  const now = async () => {
    const { connectors, allowedHere } = await readVaultConnectors(handle);
    return connectors.map((connector) => [connector.url, allowedHere(connector)]);
  };
  const store = createVaultFileConnectorStore(handle);
  const [shown] = (await store.read()).connectors;
  allowConnector(folder, shown!);
  expect(await now()).toEqual([['https://mcp.old.example/mcp', true]]);

  const { connectors } = await store.edit(shown!, (server) => ({ ...server, url: 'https://mcp.new.example/mcp' }));
  expect(await now()).toEqual([['https://mcp.new.example/mcp', false]]);
  allowConnector(folder, connectors[0]!);
  expect(await now()).toEqual([['https://mcp.new.example/mcp', true]]);
});
