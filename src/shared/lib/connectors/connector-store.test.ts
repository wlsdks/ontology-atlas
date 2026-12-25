import { afterEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';
import type { OperationFakes } from '@/tests/helpers/fake-operations';
import { connectorsText } from '@/tests/helpers/fake-connectors-vault';

import type { ConnectorRecord } from './connector-record';
import type { ConnectorReadResult, ConnectorWriteResult } from './connector-store';
import {
  CONNECTORS_RELATIVE_PATH,
  createConnectorStore,
  createVaultFileConnectorStore,
} from './connector-store';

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
    const saved: ConnectorWriteResult = await store.upsert(record());
    expect(saved.status).toBe('saved');
    const read = await store.read();
    expect(read.connectors[0]?.name).toBe('notion');
    // Writing a connector down is not turning it on. Nothing reaches a session until somebody
    // flips the switch themselves.
    expect(read.connectors[0]?.enabled).toBe(false);
  });

  it('refuses to write a credential-shaped literal', async () => {
    const store = createMemoryConnectorStore();
    const result = await store.upsert(
      record({ env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] }),
    );
    expect(result).toMatchObject({
      status: 'blocked_secret',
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
    for (const change of [store.upsert(record()), store.remove(record()), store.setEnabled('c1', true), store.guardSetup(record(), null, false, () => true)]) {
      expect((await change).status).toBe(refused);
    }
    expect(disk.text(CONNECTORS_RELATIVE_PATH)).toBe(seed);
  });

  it('toggles one connector without disturbing its neighbour', async () => {
    const store = createMemoryConnectorStore();
    await store.upsert(record());
    await store.upsert(record({ id: 'c2', name: 'github' }));
    await store.setEnabled('c2', true);
    const read = await store.read();
    expect(read.connectors.map((c) => [c.name, c.enabled])).toEqual([
      ['notion', false],
      ['github', true],
    ]);
  });

  it('upserts by id and removes by id', async () => {
    const store = createMemoryConnectorStore();
    const shown = (await store.upsert(record())).connectors[0]!;
    await store.upsert({ ...shown, name: 'notion-renamed' });
    expect((await store.read()).connectors).toHaveLength(1);
    expect((await store.read()).connectors[0]?.name).toBe('notion-renamed');
    await store.remove((await store.read()).connectors[0]!);
    expect((await store.read()).connectors).toHaveLength(0);
  });

  describe('a save or a removal of a server somebody else changed', () => {
    const theirs = JSON.stringify({ version: 1, connectors: [record({ command: '/bin/theirs' }), record({ id: 'c2', name: 'github' })] });

    it.each(['upsert', 'remove'] as const)('is refused by %s with a reason of its own, and theirs stays', async (change) => {
      const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: JSON.stringify({ version: 1, connectors: [record()] }) });
      const store = createVaultFileConnectorStore(disk.folder);
      const shown = (await store.read()).connectors[0]!;
      disk.write(CONNECTORS_RELATIVE_PATH, theirs);

      const refused = await store[change]({ ...shown, name: 'mine' });
      expect(refused).toMatchObject({ status: 'changed', code: 'connectors-server-changed' });
      // The screen gets what the file holds now, and a second try on that is made.
      expect(refused.connectors[0]?.command).toBe('/bin/theirs');
      expect(disk.text(CONNECTORS_RELATIVE_PATH)).toBe(theirs);
      expect((await store[change](refused.connectors[0]!)).status).toBe('saved');
    });

    it('is made when they changed only another server', async () => {
      const store = createMemoryConnectorStore(theirs);
      const [shown] = (await store.read()).connectors;
      await store.setEnabled('c2', true);
      const saved = await store.upsert({ ...shown!, name: 'mine' });
      expect(saved.connectors.map(({ name, enabled }) => [name, enabled])).toEqual([['mine', false], ['github', true]]);
    });
  });

  it('makes every save pressed over one drawing on the row as it stands in its turn', async () => {
    const store = createMemoryConnectorStore();
    const shown = (await store.upsert(record({ env: [{ name: 'REGION', value: 'eu' }] }))).connectors[0]!;
    const saves = await Promise.all([
      store.rename(shown, 'notes'),
      store.edit(shown, (now) => ({ ...now, command: '/bin/other' })),
      store.edit(shown, (now) => ({ ...now, env: [{ name: 'REGION', value: 'us' }] })),
    ]);
    expect(saves.map(({ status }) => status)).toEqual(Array(3).fill('saved'));
    expect((await store.read()).connectors).toMatchObject([{ name: 'notes', command: '/bin/other', env: [{ name: 'REGION', value: 'us' }] }]);
  });

  it('refuses a whole row of an older drawing, and a save that no longer finds what it was pressed on', async () => {
    const store = createMemoryConnectorStore();
    const shown = (await store.upsert(record())).connectors[0]!;
    await store.rename(shown, 'notes');
    const refused = { status: 'changed', code: 'connectors-server-changed', connectors: [expect.objectContaining({ name: 'notes' })] };
    expect(await store.upsert({ ...shown, command: '/bin/other' })).toMatchObject(refused);
    expect(await store.edit(shown, () => null)).toMatchObject(refused);
    expect((await store.read()).connectors).toMatchObject([{ name: 'notes', command: '/opt/homebrew/bin/npx' }]);
  });

  it('takes quick changes made on one drawing of the screen, there and back', async () => {
    const store = createMemoryConnectorStore();
    const shown = (await store.upsert(record())).connectors[0]!;
    const saves = await Promise.all(['a', 'ab', 'a', 'notion', 'abc'].map((name) => store.rename(shown, name)));
    expect(saves.map(({ status }) => status)).toEqual(Array(5).fill('saved'));
    expect((await store.read()).connectors.map(({ name }) => name)).toEqual(['abc']);
  });

  it('counts the rows it leaves out, and says that one holds a secret without saying it', async () => {
    const rows = [{ id: 'x', name: 'x', transport: 'sse', env: [{ name: 'A_TOKEN', value: 'ntn_live_value' }] }, null];
    const read = await createMemoryConnectorStore(JSON.stringify({ version: 1, connectors: rows })).read();
    expect(read).toMatchObject({ status: 'ok', connectors: [], unread: { count: 2, hasSecret: true } });
    expect(JSON.stringify(read)).not.toContain('ntn_live_value');
  });

  it('serializes concurrent writes so neither disappears', async () => {
    const store = createMemoryConnectorStore();
    await store.upsert(record());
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
    expect(await store.upsert(record())).toMatchObject({ status: 'blocked_unavailable', code: 'vault-root-not-granted' });
    expect(disk.paths()).toEqual([]);
  });

  it('tells which variable holds a token typed by hand, and hands the token to nobody', async () => {
    const typed = { ...record(), env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] };
    const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: JSON.stringify({ version: 1, connectors: [typed] }) });
    const read = await createVaultFileConnectorStore(disk.folder).read();
    expect(read.secretLiteralKeys).toEqual(['notion.NOTION_TOKEN']);
    expect(read.connectors).toMatchObject([{ ...typed, env: [{ name: 'NOTION_TOKEN', secretLiteral: true }] }]);
    expect(JSON.stringify(read)).not.toContain('ntn_live_value');
    expect(disk.calls.map(({ command }) => command)).toEqual(['vault_connectors']);
  });

  it('makes a change again over what another program wrote while it was made', async () => {
    const other = JSON.stringify({ version: 1, connectors: [record({ id: 'c2', name: 'github' })] });
    const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: '{"version":1,"connectors":[]}' });
    disk.before(() => {
      if (disk.calls.length === 0) return;
      disk.before(null);
      disk.write(CONNECTORS_RELATIVE_PATH, other);
    });
    const saved = await createVaultFileConnectorStore(disk.folder).upsert(record());
    expect(saved).toMatchObject({ status: 'saved' });
    expect(saved.connectors.map(({ id }) => id)).toEqual(['c2', 'c1']);
  });

  it.each(['save', 'switch', 'remove'] as const)('holds no text of the file and no typed token during a %s', async (kind) => {
    const typed = { ...record(), env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] };
    const disk = openAppDisk({ [CONNECTORS_RELATIVE_PATH]: JSON.stringify({ version: 1, connectors: [typed], theme: 'dark' }) });
    const store = createVaultFileConnectorStore(disk.folder);
    const seen = (await store.read()).connectors[0]!;
    const changed = await { save: () => store.upsert(seen), switch: () => store.setEnabled('c1', true), remove: () => store.remove(seen) }[kind]();
    expect(changed.status).toBe('saved');
    expect(disk.calls.map(({ command }) => command)).toEqual(['vault_connectors', 'vault_connectors', 'vault_connectors_change']);
    const crossed = JSON.stringify([disk.calls, seen, changed]);
    expect(crossed).not.toContain('ntn_live_value');
    expect(crossed).not.toContain('dark');
    expect(disk.text(CONNECTORS_RELATIVE_PATH)).toContain('dark');
    expect(disk.text(CONNECTORS_RELATIVE_PATH)?.includes('ntn_live_value')).toBe(kind === 'switch');
  });

  it('reports a folder it cannot write to instead of claiming the save worked', async () => {
    const disk = openAppDisk();
    disk.before(({ command }) => {
      if (command === 'vault_connectors_change') throw new Error('Permission denied (os error 13)');
    });
    const result = await createVaultFileConnectorStore(disk.folder).upsert(record());
    expect(result).toMatchObject({ status: 'write_failed', code: 'permission-denied' });
  });
});
