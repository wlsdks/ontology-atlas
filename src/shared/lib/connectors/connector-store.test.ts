import { afterEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';
import type { OperationFakes } from '@/tests/helpers/fake-operations';
import { connectorsText } from '@/tests/helpers/fake-connectors-vault';

import type { ConnectorRecord } from './connector-record';
import type { ConnectorReadResult, ConnectorWriteResult } from './connector-store';
import {
  CONNECTORS_RELATIVE_PATH,
  CONNECTORS_VAULT_FILE,
  createConnectorStore,
  createVaultFileConnectorStore,
} from './connector-store';
import { VAULT_SIDECAR_DIR } from '../vault-folder/vault-sidecar';

function record(overrides: Partial<ConnectorRecord> = {}): ConnectorRecord {
  return {
    id: 'c1',
    name: 'notion',
    transport: 'stdio',
    command: '/opt/homebrew/bin/npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    env: [{ name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' }],
    headers: [],
    enabled: false,
    ...overrides,
  };
}

function createMemoryConnectorStore(seed: string | null = null) {
  let text = seed;
  return createConnectorStore(connectorsText(() => text, (next) => { text = next; }));
}

afterEach(() => vi.unstubAllGlobals());

describe('connector store', () => {
  it('starts empty when nothing has been attached yet', async () => {
    const store = createMemoryConnectorStore();
    const read: ConnectorReadResult = await store.read();
    expect(read).toEqual({ status: 'missing', connectors: [], secretLiteralKeys: [] });
  });

  it('saves and reads back a connector, still off', async () => {
    const store = createMemoryConnectorStore();
    const saved: ConnectorWriteResult = await store.save([record()]);
    expect(saved.status).toBe('saved');
    const read = await store.read();
    expect(read.connectors[0]?.name).toBe('notion');
    // Writing a connector down is not turning it on. Nothing reaches a session until somebody
    // flips the switch themselves.
    expect(read.connectors[0]?.enabled).toBe(false);
  });

  it('refuses to write a credential-shaped literal and names the variable', async () => {
    const store = createMemoryConnectorStore();
    const result = await store.save([
      record({ env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] }),
    ]);
    expect(result).toMatchObject({
      status: 'blocked_secret',
      keys: ['notion.NOTION_TOKEN'],
    });
    // …and nothing landed: a refused save leaves the previous file untouched.
    expect((await store.read()).status).toBe('missing');
  });

  it.each([
    ['{ this is not our file', 'malformed', 'blocked_malformed'],
    ['{"version":2,"servers":[]}', 'newer', 'blocked_newer'],
  ] as const)('never overwrites a file it could not read: %s', async (seed, status, refused) => {
    // The file may hold connectors somebody spent time on, or a newer format from a later
    // build. Replacing it with what this build has in memory turns "could not read" into
    // "deleted".
    const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: seed });
    const store = createVaultFileConnectorStore(disk.folder);
    expect((await store.read()).status).toBe(status);
    for (const change of [store.save([record()]), store.upsert(record()), store.remove('c1'), store.setEnabled('c1', true), store.guardSetup(record(), null, false, () => true)]) {
      expect((await change).status).toBe(refused);
    }
    expect(disk.text(CONNECTORS_RELATIVE_PATH)).toBe(seed);
  });

  it('toggles one connector without disturbing its neighbour', async () => {
    const store = createMemoryConnectorStore();
    await store.save([record(), record({ id: 'c2', name: 'github' })]);
    await store.setEnabled('c2', true);
    const read = await store.read();
    expect(read.connectors.map((c) => [c.name, c.enabled])).toEqual([
      ['notion', false],
      ['github', true],
    ]);
  });

  it('upserts by id and removes by id', async () => {
    const store = createMemoryConnectorStore();
    await store.upsert(record());
    await store.upsert(record({ name: 'notion-renamed' }));
    expect((await store.read()).connectors).toHaveLength(1);
    expect((await store.read()).connectors[0]?.name).toBe('notion-renamed');
    await store.remove('c1');
    expect((await store.read()).connectors).toHaveLength(0);
  });

  it('serializes concurrent writes so neither disappears', async () => {
    const store = createMemoryConnectorStore();
    await store.save([record()]);
    await Promise.all([
      store.upsert(record({ id: 'c2', name: 'github' })),
      store.upsert(record({ id: 'c3', name: 'linear' })),
    ]);
    expect((await store.read()).connectors.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
  });

  it('says why the file was not read rather than pretending it is empty', async () => {
    const notGranted: OperationFakes = {
      vault_connectors: () => ({ refused: { code: 'vault-root-not-granted', class: 'not-allowed', retry: { kind: 'ask' } } }),
    };
    const disk = openAppDisk({}, notGranted);
    const store = createVaultFileConnectorStore(disk.folder);
    expect(await store.read()).toMatchObject({ status: 'unavailable', code: 'vault-root-not-granted' });
    expect(await store.save([record()])).toMatchObject({ status: 'blocked_unavailable', code: 'vault-root-not-granted' });
    expect(disk.paths()).toEqual([]);
  });

  it('tells which variable holds a token typed by hand, and hands the token to nobody', async () => {
    const typed = { ...record(), env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] };
    const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: JSON.stringify({ version: 1, connectors: [typed] }) });
    const read = await createVaultFileConnectorStore(disk.folder).read();
    expect(read.secretLiteralKeys).toEqual(['notion.NOTION_TOKEN']);
    expect(read.connectors).toEqual([{ ...typed, env: [{ name: 'NOTION_TOKEN', secretLiteral: true }] }]);
    expect(disk.calls.map(({ command }) => command)).toEqual(['vault_connectors']);
  });

  it('makes a change again over what another program wrote while it was made', async () => {
    const other = JSON.stringify({ version: 1, connectors: [record({ id: 'c2', name: 'github' })] });
    const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: '{"version":1,"connectors":[]}' });
    disk.before(() => {
      // Between the read of the bytes to compare and the read of what they say, whichever comes first.
      if (!disk.calls.some(({ command }) => /^(?:read_vault|vault_connectors)/.test(command))) return;
      disk.before(null);
      disk.write(CONNECTORS_RELATIVE_PATH, other);
    });
    const saved = await createVaultFileConnectorStore(disk.folder).upsert(record());
    expect(saved).toMatchObject({ status: 'saved' });
    expect(saved.connectors.map(({ id }) => id)).toEqual(['c2', 'c1']);
  });

  it('writes into the vault sidecar and gives that folder its own ignore rule', async () => {
    // Somebody's vault is their own Git repository and knows nothing about this repository's
    // root ignore rule. Without the sidecar carrying one, their first `git add .` commits the
    // shape of their tooling.
    const disk = openAppDisk();
    await createVaultFileConnectorStore(disk.folder).save([record()]);
    expect(CONNECTORS_RELATIVE_PATH).toBe(`${VAULT_SIDECAR_DIR}/${CONNECTORS_VAULT_FILE}`);
    expect(disk.text(`${VAULT_SIDECAR_DIR}/.gitignore`)).toBe(
      '# Ontology Atlas local runtime state: not for commit.\n*\n',
    );
    expect(disk.text(CONNECTORS_RELATIVE_PATH)).toContain('connector:c1:NOTION_TOKEN');
  });

  it('leaves an ignore file the person already wrote alone', async () => {
    const disk = openAppDisk({ [`${VAULT_SIDECAR_DIR}/.gitignore`]: 'keep-me\n' });
    await createVaultFileConnectorStore(disk.folder).save([record()]);
    expect(disk.text(`${VAULT_SIDECAR_DIR}/.gitignore`)).toBe('keep-me\n');
  });

  it('reports a folder it cannot write to instead of claiming the save worked', async () => {
    const disk = openAppDisk();
    disk.before(({ command }) => {
      if (command === 'write_vault_text_file') throw new Error('Permission denied (os error 13)');
    });
    const result = await createVaultFileConnectorStore(disk.folder).save([record()]);
    expect(result.status).toBe('write_failed');
  });
});
