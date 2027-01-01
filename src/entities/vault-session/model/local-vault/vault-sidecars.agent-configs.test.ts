import { afterEach, describe, expect, it, vi } from 'vitest';

import { bundledServerLaunch } from '@/shared/config';

import { readMcpJson } from '../../lib/mcp-json-entry';
import { filesForClient } from '../../lib/agent-clients';
import { readVaultSidecars, removeMcpJsonEntry, writeAgentConfigFiles } from './vault-sidecars';

const links = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listTauriVaultLinks: async () => links.names,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: () => '/vaults/shop',
}));
afterEach(() => { links.names = []; });

const shown = (raw: string) => readMcpJson(raw).entry!.shown;

/** A folder behind the File System Access calls the config write makes, kept as path → text. */
function folder(files: Record<string, string> = {}) {
  const directory = (prefix: string): FileSystemDirectoryHandle => ({
    name: prefix || 'shop',
    kind: 'directory',
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      const path = `${prefix}${name}`;
      if (!(path in files) && !options?.create) throw new DOMException(path, 'NotFoundError');
      return {
        kind: 'file',
        name,
        getFile: async () => new File([files[path]!], name),
        createWritable: async () => ({
          write: async (text: string) => { files[path] = text; },
          close: async () => undefined,
        }),
      } as unknown as FileSystemFileHandle;
    },
    removeEntry: async (name: string) => { delete files[`${prefix}${name}`]; },
    getDirectoryHandle: async (name: string) => directory(`${prefix}${name}/`),
  }) as unknown as FileSystemDirectoryHandle;
  return { root: directory(''), files };
}

const LAUNCH = bundledServerLaunch('/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp');

describe('writeAgentConfigFiles for one agent', () => {
  it("writes only Claude Code's file, holding the ontology-atlas entry, when its connect is pressed", async () => {
    const { root, files } = folder();
    expect(await writeAgentConfigFiles(root, LAUNCH, filesForClient('claude-code'))).toEqual({ created: 1, skipped: 0 });
    expect(Object.keys(files)).toEqual(['.mcp.json']);
    expect(files['.mcp.json']).toContain('ontology-atlas');
  });

  it("writes only Codex's file, holding the ontology-atlas entry, when its connect is pressed", async () => {
    const { root, files } = folder();
    expect(await writeAgentConfigFiles(root, LAUNCH, filesForClient('codex'))).toEqual({ created: 1, skipped: 0 });
    expect(Object.keys(files)).toEqual(['.codex/config.toml']);
    expect(files['.codex/config.toml']).toContain('ontology-atlas');
  });

  it('leaves a config the folder already holds as it is', async () => {
    const { root, files } = folder({ '.mcp.json': '{"mcpServers":{"other":{}}}' });
    expect(await writeAgentConfigFiles(root, LAUNCH, filesForClient('claude-code'))).toEqual({ created: 0, skipped: 1 });
    expect(files['.mcp.json']).toBe('{"mcpServers":{"other":{}}}');
  });

  it.each(['{}', '{"mcpServers":{}}\n'])('fills a config that holds nothing: %s', async (empty) => {
    const { root, files } = folder({ '.mcp.json': empty });
    expect((await readVaultSidecars(root, ['agentConfigStatus'])).agentConfigStatus).toMatchObject({ mcpJson: false, mcpJsonLacksEntry: false });
    expect(await writeAgentConfigFiles(root, LAUNCH, filesForClient('claude-code'))).toEqual({ created: 1, skipped: 0 });
    expect(readMcpJson(files['.mcp.json']!).entry).not.toBeNull();
  });
});

describe('removeMcpJsonEntry', () => {
  it('removes the file Atlas wrote, and its Undo puts the same text back', async () => {
    const { root, files } = folder();
    await writeAgentConfigFiles(root, LAUNCH, filesForClient('claude-code'));
    const written = files['.mcp.json'];
    const undo = await removeMcpJsonEntry(root, shown(written!));
    expect(files).toEqual({});
    await undo();
    expect(files['.mcp.json']).toBe(written);
  });

  it("keeps another tool's server, and refuses an Undo over a file written since", async () => {
    const both = `{ "mcpServers": { "other": {"command":"x"}, "ontology-atlas": {"command":"y"} } }`;
    const { root, files } = folder({ '.mcp.json': both });
    const undo = await removeMcpJsonEntry(root, shown(both));
    expect(files['.mcp.json']).toBe('{ "mcpServers": { "other": {"command":"x"} } }');
    files['.mcp.json'] = '{"mcpServers":{"newer":{}}}';
    await expect(undo()).rejects.toThrow();
    expect(files['.mcp.json']).toBe('{"mcpServers":{"newer":{}}}');
  });

  it('refuses an entry that is no longer the one shown', async () => {
    const mine = '{"mcpServers":{"ontology-atlas":{"command":"/mine","args":[]}}}';
    const { root, files } = folder({ '.mcp.json': mine });
    await expect(removeMcpJsonEntry(root, shown('{"mcpServers":{"ontology-atlas":{"command":"/atlas","args":[]}}}'))).rejects.toMatchObject({ code: 'mcp-entry-changed' });
    expect(files['.mcp.json']).toBe(mine);
  });

  it('tells a link, which the folder shows no file for, from a file that is not there', async () => {
    const { root } = folder({});
    const status = async () => (await readVaultSidecars(root, ['agentConfigStatus'])).agentConfigStatus;
    expect(await status()).toMatchObject({ mcpJson: false, mcpJsonLinked: false, codexConfigLinked: false });
    links.names = ['.mcp.json', '.codex'];
    expect(await status()).toMatchObject({ mcpJsonLinked: true, codexConfigLinked: true });
  });

  it('refuses a file that is a link, and says so before the press', async () => {
    const text = '{"mcpServers":{"ontology-atlas":{"command":"y"}}}';
    const { root, files } = folder({ '.mcp.json': text });
    links.names = ['.mcp.json'];
    expect((await readVaultSidecars(root, ['agentConfigStatus'])).agentConfigStatus?.mcpJsonEntry?.blocked).toBe('mcp-file-linked');
    await expect(removeMcpJsonEntry(root, shown(text))).rejects.toMatchObject({ code: 'mcp-file-linked' });
    expect(files['.mcp.json']).toBe(text);
  });
});
