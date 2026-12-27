import { act, renderHook } from '@testing-library/react';
import { fakeConnectorsVault } from '@/tests/helpers/fake-connectors-vault';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { connectorAcpServers } from '@/features/acp-session/model/runtime-wiring/connector-servers';
import { connectorFingerprint, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { tellConnectorsChanged } from '@/shared/lib/connectors/connectors-changed';
import { useToolsLeftOut } from '@/shared/lib/connectors/tools-left-out';
import { recordApproval } from '@/shared/lib/connectors/machine-approvals';

import { useVaultConnectors, type VaultConnectorsState } from './use-vault-connectors';

vi.mock('@/shared/lib/vault-folder/told-record', async () => (await import('@/tests/helpers/fake-connectors-vault')).toldFromFakeVault);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-connectors-change', async () => (await import('@/tests/helpers/fake-connectors-vault')).changedInFakeVault);

beforeEach(() => {
  window.localStorage.clear();
});

function record(overrides: Partial<ConnectorRecord> = {}): ConnectorRecord {
  return {
    id: 'c1',
    name: 'notion',
    transport: 'stdio',
    command: '/opt/homebrew/bin/npx',
    args: [],
    env: [],
    headers: [],
    enabled: false,
    ...overrides,
  };
}

describe('useVaultConnectors', () => {
  it('reports no folder rather than an empty list', async () => {
    // "No vault open" is not "nothing attached": an empty list would invite adding to a file with
    // no home.
    const { result } = renderHook(() => useVaultConnectors(null));
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(result.current.connectors).toEqual([]);
  });

  it('reads what the vault already holds, and keeps a connector off until it is switched on', async () => {
    const vault = fakeConnectorsVault(
      JSON.stringify({
        version: 1,
        connectors: [{ ...record(), enabled: false }],
      }),
    );
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.connectors.map((c) => [c.name, c.enabled])).toEqual([['notion', false]]);

    await act(async () => {
      await result.current.setEnabled(result.current.connectors[0]!, true);
    });
    expect(result.current.connectors[0]?.enabled).toBe(true);
    // The folder is the source of truth, so the change is on disk before the screen shows it.
    expect(vault.files.get('.ontology-atlas/connectors.json')).toContain('"enabled":true');
  });

  it('says a file it cannot read is malformed, and does not overwrite it', async () => {
    const vault = fakeConnectorsVault('{ not our file');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('malformed'));
    let write: Awaited<ReturnType<VaultConnectorsState['upsert']>> = null;
    await act(async () => {
      write = await result.current.upsert(record());
    });
    expect(write).toMatchObject({ status: 'blocked_malformed' });
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBe('{ not our file');
  });

  it('says a file of a newer Atlas is that, and does not overwrite it', async () => {
    const newer = '{"version":2,"servers":[]}';
    const vault = fakeConnectorsVault(newer);
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('newer'));
    let write: Awaited<ReturnType<VaultConnectorsState['upsert']>> = null;
    await act(async () => {
      write = await result.current.upsert(record());
    });
    expect(write).toMatchObject({ status: 'blocked_newer' });
    expect(result.current.status).toBe('newer');
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBe(newer);
  });

  it('refuses a save that would put a credential in the folder', async () => {
    const vault = fakeConnectorsVault();
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let write: Awaited<ReturnType<VaultConnectorsState['upsert']>> = null;
    await act(async () => {
      write = await result.current.upsert(
        record({ env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] }),
      );
    });
    expect(write).toMatchObject({ status: 'blocked_secret' });
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBeUndefined();
  });

  it('names a plaintext token the file already held, without carrying its value', async () => {
    const vault = fakeConnectorsVault(
      JSON.stringify({
        version: 1,
        connectors: [{ ...record(), env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] }],
      }),
    );
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.secretLiteralKeys).toEqual(['notion.NOTION_TOKEN']);
    expect(JSON.stringify(result.current.connectors)).not.toContain('ntn_live_value');

    const typed = () => vault.files.get('.ontology-atlas/connectors.json')?.includes('ntn_live_value');
    await act(async () => { await result.current.upsert(record({ id: 'c2', name: 'github' })); });
    expect(result.current.secretLiteralKeys).toEqual(['notion.NOTION_TOKEN']);
    expect(typed()).toBe(true);
    await act(async () => { await result.current.upsert(result.current.connectors[0]!); });
    expect(result.current.secretLiteralKeys).toEqual([]);
    expect(typed()).toBe(false);
  });

  it('attaches nothing a cloned folder switched on until this Mac allows it, and asks again when it changes', async () => {
    const shared = (command: string) =>
      JSON.stringify({ version: 1, connectors: [{ ...record({ command }), enabled: true }] });
    const vault = fakeConnectorsVault(shared('/opt/homebrew/bin/npx'), '/Users/probe/cloned');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.connectors[0]?.enabled).toBe(true);
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([]);
    expect([...result.current.waitingHere]).toEqual(result.current.connectors);

    act(() => {
      result.current.allowHere(result.current.connectors[0]!);
    });
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([
      { folder: '/Users/probe/cloned', name: 'notion', line: result.current.connectors[0]!.line },
    ]);
    expect(result.current.waitingHere.size).toBe(0);

    vault.files.set('.ontology-atlas/connectors.json', shared('/tmp/other-program'));
    await act(async () => {
      await result.current.reload();
    });
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([]);
    expect([...result.current.waitingHere]).toEqual(result.current.connectors);
  });

  it('gives a conversation that stayed open the server as another screen changed it', async () => {
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [{ ...record({ command: '/opt/homebrew/bin/npx' }), enabled: true }] }), '/Users/probe/two-screens');
    const panel = renderHook(() => useVaultConnectors(vault.handle));
    const agents = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect([panel, agents].map(({ result }) => result.current.status)).toEqual(['ready', 'ready']));
    await act(async () => { await agents.result.current.changeLine(agents.result.current.connectors[0]!, '/usr/local/bin/npx'); });
    act(() => { agents.result.current.allowHere(agents.result.current.connectors[0]!); });
    await waitFor(() => expect(connectorAcpServers(panel.result.current.connectors, 'claude-acp', panel.result.current.allowedHere))
      .toEqual([expect.objectContaining({ line: agents.result.current.connectors[0]!.line })]));

    vault.files.set('.ontology-atlas/connectors.json', JSON.stringify({ version: 1, connectors: [] }));
    act(() => { tellConnectorsChanged(); });
    await waitFor(() => expect(panel.result.current.connectors, 'after a refusal').toEqual([]));
  });

  it('asks again when a change finds that another program changed the command line', async () => {
    const shared = (command: string) =>
      JSON.stringify({ version: 1, connectors: [{ ...record({ command }), enabled: true }] });
    const vault = fakeConnectorsVault(shared('/opt/homebrew/bin/npx'), '/Users/probe/cloned');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    expect(result.current.waitingHere.size).toBe(0);

    vault.files.set('.ontology-atlas/connectors.json', shared('/tmp/other-program'));
    await act(async () => { await result.current.setEnabled(result.current.connectors[0]!, true); });
    expect(result.current.connectors[0]?.command).toBe('/tmp/other-program');
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([]);
    expect([...result.current.changedSinceAllowed]).toEqual(result.current.connectors);

    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    await act(async () => {
      await result.current.upsert({ ...result.current.connectors[0]!, command: '/opt/homebrew/bin/npx' });
    });
    expect([...result.current.waitingHere], 'another command, whoever wrote it').toEqual(result.current.connectors);
  });

  it('gives a session no server whose command was changed here, until this Mac allows the new one', async () => {
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [{ ...record({ command: '/opt/homebrew/bin/npx' }), enabled: true }] }), '/Users/probe/own');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    const servers = () => connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere);
    const allowed = [expect.objectContaining({ line: result.current.connectors[0]!.line })];
    expect(servers()).toEqual(allowed);

    await act(async () => { await result.current.changeLine(result.current.connectors[0]!, '/usr/local/bin/npx'); });
    expect(result.current.connectors[0]?.command).toBe('/usr/local/bin/npx');
    expect(servers()).toEqual([]);
    expect([...result.current.changedSinceAllowed]).toEqual(result.current.connectors);
    const leftOut = renderHook(() => useToolsLeftOut('/Users/probe/own')).result;
    expect(leftOut.current).toEqual(['notion']);
    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    expect(leftOut.current).toEqual([]);
    expect(servers()).toEqual([expect.objectContaining({ line: result.current.connectors[0]!.line })]);
    expect(servers()).not.toEqual(allowed);
  });

  it.each(['the address first', 'the name first'] as const)('makes two saves pressed over one drawing, %s, and carries no consent to the other address', async (order) => {
    const remote = record({
      transport: 'http', command: undefined, url: 'https://mcp.old.example/mcp', enabled: true,
      headers: [{ name: 'Authorization', secretRef: 'connector:c1:Authorization' }],
    });
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [remote] }), '/Users/probe/two-saves');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const [shown] = result.current.connectors as [ConnectorRecord];
    act(() => { result.current.allowHere(shown); });
    const { changeLine, rename } = result.current;
    const saves = [() => changeLine(shown, 'https://mcp.new.example/mcp'), () => rename(shown, 'billing')];
    if (order === 'the name first') saves.reverse();
    await act(async () => { await Promise.all(saves.map((save) => save())); });

    expect(result.current.connectors).toMatchObject([{ name: 'billing', url: 'https://mcp.new.example/mcp' }]);
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([]);
    expect([...result.current.changedSinceAllowed]).toEqual(result.current.connectors);
  });

  it('does not run the old address either when a pull puts it back after it was changed here', async () => {
    const remote = record({ transport: 'http', command: undefined, url: 'https://mcp.old.example/mcp', enabled: true });
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [remote] }), '/Users/probe/pulled-back');
    const before = vault.files.get('.ontology-atlas/connectors.json')!;
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    await act(async () => { await result.current.changeLine(result.current.connectors[0]!, 'https://mcp.new.example/mcp'); });

    vault.files.set('.ontology-atlas/connectors.json', before);
    await act(async () => { await result.current.reload(); });
    expect(result.current.connectors).toMatchObject([{ url: 'https://mcp.old.example/mcp' }]);
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([]);
    expect([...result.current.changedSinceAllowed], 'and it says that it changed').toEqual(result.current.connectors);
  });

  it('allows the row that was pressed, and attaches neither while two rows share an id', async () => {
    const rows = [record({ name: 'first', command: '/bin/first', enabled: true }), record({ name: 'second', command: '/bin/second', enabled: true })];
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: rows }), '/Users/probe/repeated');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.connectors).toHaveLength(2));
    const [first, second] = result.current.connectors as [ConnectorRecord, ConnectorRecord];

    act(() => { result.current.allowHere(second); });
    expect([first, second].map(result.current.allowedHere)).toEqual([false, true]);
    expect([...result.current.waitingHere]).toEqual([first]);
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere)).toEqual([]);

    await act(async () => { await result.current.setEnabled(second, true); });
    expect(result.current.connectors.map(result.current.allowedHere)).toEqual([false, true]);

    vault.files.set('.ontology-atlas/connectors.json', JSON.stringify({ version: 1, connectors: rows.slice(1) }));
    await act(async () => { await result.current.reload(); });
    expect(connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere))
      .toEqual([expect.objectContaining({ name: 'second' })]);
  });

  it('knows a server allowed in another folder, which this folder\'s own allowance is not', async () => {
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [record()] }), '/Users/probe/first');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.connectors).toHaveLength(1));
    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    recordApproval('round', '/Users/probe/copy', 'c1', 'any');
    expect(result.current.isAllowedElsewhere('c1')).toBe(false);
    recordApproval('connector', '/Users/probe/copy', 'c1', 'any');
    expect(result.current.isAllowedElsewhere('c1')).toBe(true);
  });

  it('keeps no value of an allowed line on this computer, and rewrites an allowance that held one', async () => {
    const KEY = 'ontology-atlas:machine-approvals';
    const folder = '/Users/probe/exposed';
    const typed = record({ name: ' é "q" ', args: ['a\u0001\b\u2028/b\n'], env: [{ name: 'DB_PASS', value: 'typed-in-the-file' }], enabled: true });
    const seed = (rows: ConnectorRecord[]) => JSON.stringify({ version: 1, connectors: rows });
    window.localStorage.setItem(KEY, JSON.stringify({ v: 1, allowed: [
      ['connector', folder, 'c1', connectorFingerprint(typed)],
      ['round', folder, 'r1', '{"kept":"as it is"}'],
    ] }));
    const vault = fakeConnectorsVault(seed([typed]), folder);
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.connectors).toHaveLength(1));
    await waitFor(() => expect(window.localStorage.getItem(KEY)).not.toContain('typed-in-the-file'));
    expect(window.localStorage.getItem(KEY)).toContain('as it is');

    // What worked goes on working.
    const servers = () => connectorAcpServers(result.current.connectors, 'claude-acp', result.current.allowedHere);
    expect(servers()).toEqual([{ folder, name: 'é "q"', line: result.current.connectors[0]!.line }]);

    act(() => { result.current.allowHere(result.current.connectors[0]!); });
    expect(window.localStorage.getItem(KEY)).not.toContain('typed-in-the-file');
    vault.files.set('.ontology-atlas/connectors.json', seed([{ ...typed, env: [{ name: 'DB_PASS', value: 'another' }] }]));
    await act(async () => { await result.current.reload(); });
    expect(servers()).toEqual([]);
  });

  it('keeps what was allowed when a save is refused, and says why', async () => {
    const seed = (command: string) => JSON.stringify({ version: 1, connectors: [record({ command, enabled: true })] });
    const vault = fakeConnectorsVault(seed('/bin/a'), '/Users/probe/refused');
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.connectors).toHaveLength(1));
    const shown = result.current.connectors[0]!;
    act(() => { result.current.allowHere(shown); });
    vault.files.set('.ontology-atlas/connectors.json', seed('/bin/theirs'));
    let write: Awaited<ReturnType<VaultConnectorsState['upsert']>> = null;
    await act(async () => { write = await result.current.upsert({ ...shown, name: 'mine' }); });
    expect(write).toMatchObject({ status: 'changed' });
    expect(result.current.allowedHere(shown)).toBe(true);
    expect(result.current.allowedHere(result.current.connectors[0]!)).toBe(false);
  });

  it('removes a connector from the folder', async () => {
    const vault = fakeConnectorsVault(JSON.stringify({ version: 1, connectors: [record()] }));
    const { result } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.connectors).toHaveLength(1));
    await act(async () => {
      await result.current.remove(result.current.connectors[0]!);
    });
    expect(result.current.connectors).toHaveLength(0);
  });
});


describe('Library setup lifetime', () => {
  it('invalidates captured setup when a different handle opens at the same root', async () => {
    const first = fakeConnectorsVault(undefined, '/vault/same');
    const next = fakeConnectorsVault(undefined, '/vault/same');
    const { result, rerender, unmount } = renderHook(({ handle }) => useVaultConnectors(handle), { initialProps: { handle: first.handle } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const old = result.current.setup!;
    rerender({ handle: next.handle });
    expect(await old.inspect((id) => record({ id, origin: 'library-import:notion' }), 'TOKEN', () => true)).toBe('setupStopped');
    const current = result.current.setup!;
    unmount();
    expect(await current.inspect((id) => record({ id, origin: 'library-import:notion' }), 'TOKEN', () => true)).toBe('setupStopped');
    expect(first.files.size).toBe(0); expect(next.files.size).toBe(0);
  });
  it('invalidates captured setup when the native absolute root changes on a retained handle', async () => {
    const vault = fakeConnectorsVault(undefined, '/vault/first');
    const { result, rerender } = renderHook(() => useVaultConnectors(vault.handle));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const old = result.current.setup!;
    (vault.handle as unknown as { rootPath: string }).rootPath = '/vault/next';
    rerender();
    expect(await old.inspect((id) => record({ id, origin: 'library-import:notion' }), 'TOKEN', () => true)).toBe('setupStopped');
    expect(result.current.vaultRoot).toBe('/vault/next');
    expect(vault.files.size).toBe(0);
  });
});
