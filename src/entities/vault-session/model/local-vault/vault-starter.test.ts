import { describe, expect, it, vi } from 'vitest';

vi.mock('./vault-sidecars', () => ({
  resolveBundledLaunch: vi.fn(async () => null),
  writeAgentConfigFiles: vi.fn(),
}));

import { FULL_STARTER_SHAPE, writeVaultStarter } from './vault-starter';

/** A folder over `files` (vault-relative path to content) that refuses to write any path `refused` matches. */
function folder(files: Map<string, string>, refused: { pattern: RegExp | null }, prefix = ''): FileSystemDirectoryHandle {
  const at = (child: string) => (prefix ? `${prefix}/${child}` : child);
  return {
    kind: 'directory',
    name: prefix || 'vault',
    async getDirectoryHandle(child: string) {
      return folder(files, refused, at(child));
    },
    async getFileHandle(child: string, options: { create?: boolean } = {}) {
      const path = at(child);
      if (!files.has(path) && !options.create) throw new DOMException(`File not found: ${path}`, 'NotFoundError');
      return {
        kind: 'file',
        name: child,
        async createWritable() {
          if (refused.pattern?.test(path)) throw new DOMException(`Write refused: ${path}`, 'NotAllowedError');
          let content = '';
          return {
            async write(chunk: string) { content += chunk; },
            async close() { files.set(path, content); },
          };
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle;
}

const ontologyFiles = (files: Map<string, string>) =>
  [...files].filter(([path, body]) => path.endsWith('.md') && /^kind: (project|domain|capability|element|vault-readme)$/m.test(body));

describe('writeVaultStarter after a failed write', () => {
  it('reports the first failure, writes the rest, and on retry writes only what is missing', async () => {
    const files = new Map<string, string>();
    const refused = { pattern: /(^|\/)example-element\.md$/ as RegExp | null };
    const first = await writeVaultStarter(folder(files, refused), 'en', FULL_STARTER_SHAPE);
    expect(first.firstFailure).toBeInstanceOf(DOMException);
    expect(ontologyFiles(files)).toHaveLength(4);

    const saved = `${files.get('project.md')}\nExisting work must survive retry.\n`;
    files.set('project.md', saved);
    refused.pattern = null;
    const retry = await writeVaultStarter(folder(files, refused), 'en', FULL_STARTER_SHAPE);

    expect(retry.firstFailure).toBeNull();
    expect(retry.markdownCreated).toBe(1);
    expect(files.get('project.md')).toBe(saved);
    expect(ontologyFiles(files)).toHaveLength(5);
  });
});
