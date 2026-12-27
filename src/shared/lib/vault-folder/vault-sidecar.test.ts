import { describe, expect, it } from 'vitest';

import { createVaultAgentWorkReceiptStore } from '../meaning-transition/agent-work-receipt';
import { openVaultSidecar, VAULT_SIDECAR_DIR } from './vault-sidecar';

const IGNORE_PATH = `${VAULT_SIDECAR_DIR}/.gitignore`;
const IGNORE_TEXT = '# Ontology Atlas local runtime state: not for commit.\n*\n';

/** A folder tree in memory, holding as much of the File System Access API as the writers call. */
function memoryVault() {
  const files = new Map<string, string>();
  const directories = new Set<string>();
  const notFound = () => new DOMException('not found', 'NotFoundError');
  const join = (base: string, name: string) => (base ? `${base}/${name}` : name);
  const directory = (path: string): FileSystemDirectoryHandle =>
    ({
      getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
        const child = join(path, name);
        if (!directories.has(child)) {
          if (!options?.create) throw notFound();
          directories.add(child);
        }
        return directory(child);
      },
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        const file = join(path, name);
        if (!files.has(file)) {
          if (!options?.create) throw notFound();
          files.set(file, '');
        }
        return {
          getFile: async () => new File([files.get(file) ?? ''], 'file'),
          createWritable: async () => {
            let written = '';
            return {
              write: async (text: string) => {
                written += text;
              },
              close: async () => {
                files.set(file, written);
              },
            };
          },
        };
      },
    }) as unknown as FileSystemDirectoryHandle;
  return { files, directories, root: directory('') };
}

describe('openVaultSidecar', () => {
  it.each([
    { state: 'no folder yet', folder: false, ignore: undefined, expected: IGNORE_TEXT },
    { state: 'a folder an older build made without the rule', folder: true, ignore: undefined, expected: IGNORE_TEXT },
    { state: 'an ignore file the person wrote', folder: true, ignore: 'activity.jsonl\n', expected: 'activity.jsonl\n' },
  ])('leaves the folder with an ignore rule for $state', async ({ folder, ignore, expected }) => {
    const vault = memoryVault();
    if (folder) vault.directories.add(VAULT_SIDECAR_DIR);
    if (ignore !== undefined) vault.files.set(IGNORE_PATH, ignore);
    await openVaultSidecar(vault.root, { create: true });
    await openVaultSidecar(vault.root, { create: true });
    expect(vault.files.get(IGNORE_PATH)).toBe(expected);
  });

  it('only reads when asked not to create, so a missing folder stays missing', async () => {
    const vault = memoryVault();
    await expect(openVaultSidecar(vault.root, { create: false })).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    vault.directories.add(VAULT_SIDECAR_DIR);
    await openVaultSidecar(vault.root, { create: false });
    expect(vault.files.has(IGNORE_PATH)).toBe(false);
  });

  it('keeps the agent work receipts a writer appends out of Git', async () => {
    const vault = memoryVault();
    await createVaultAgentWorkReceiptStore(vault.root).append({
      v: 1,
      id: 'session-1:tool-1',
      at: '2026-11-29T04:00:00.000Z',
      updatedAt: '2026-11-29T04:00:00.000Z',
      agent: 'claude-acp',
      request: 'link the payment capability',
      tool: 'add_relations',
      decision: 'allowed',
      result: 'pending',
      items: [],
    });
    expect(vault.files.get(`${VAULT_SIDECAR_DIR}/acp-work.jsonl`)).toContain('session-1:tool-1');
    expect(vault.files.get(IGNORE_PATH)).toBe(IGNORE_TEXT);
  });
});
