import { describe, expect, it, vi } from 'vitest';

vi.mock('./vault-sidecars', () => ({
  resolveBundledLaunch: vi.fn(async () => null),
  writeAgentConfigFiles: vi.fn(),
}));

import { ORGANIZATION_TEMPLATE, organizationTemplateFor } from '@/shared/lib/vault-folder/organization-template';

import { FULL_STARTER_SHAPE, writeVaultStarter } from './vault-starter';
import { resolveBundledLaunch } from './vault-sidecars';

/** A folder over `files` (vault-relative path to content) that refuses to write any path `refused` matches. */
function folder(
  files: Map<string, string>,
  refused: { pattern: RegExp | null },
  prefix = '',
  folders = new Set<string>(),
): FileSystemDirectoryHandle {
  const at = (child: string) => (prefix ? `${prefix}/${child}` : child);
  return {
    kind: 'directory',
    name: prefix || 'vault',
    async getDirectoryHandle(child: string) {
      folders.add(at(child));
      return folder(files, refused, at(child), folders);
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

describe('writeVaultStarter for an organization', () => {
  it('turns a folder of notes into an organization folder and leaves every file in it byte for byte', async () => {
    const notes: Array<[string, string]> = [
      ['2026-11-09-kickoff.md', '# Kickoff\r\n\nMina: refunds over 500 go to finance.  \n'],
      ['meetings/standup.md', '---\ntitle: Standup\n---\nRui owns the ledger.\n'],
      ['sources/received.txt', 'as received'],
    ];
    const files = new Map<string, string>(notes);
    const result = await writeVaultStarter(folder(files, { pattern: null }), 'en', { map: false, wiki: false, organization: true });

    for (const [path, body] of notes) expect(files.get(path)).toBe(body);
    // The one file added is the shape file; nothing is moved, copied or deleted.
    expect([...files.keys()].sort()).toEqual([...notes.map(([path]) => path), 'organization/_template.md'].sort());
    expect(result).toMatchObject({ firstFailure: null });
  });

  it('writes the shape contract and an empty sources folder, and nothing made for code', async () => {
    const files = new Map<string, string>();
    const folders = new Set<string>();
    const written: string[] = [];
    vi.mocked(resolveBundledLaunch).mockClear();
    const result = await writeVaultStarter(
      folder(files, { pattern: null }, '', folders),
      'ko',
      { map: false, wiki: false, organization: true },
      (path) => written.push(path),
    );

    expect([...files.keys()]).toEqual(['organization/_template.md']);
    expect(written).toEqual(['organization/_template.md']);
    expect([...folders].sort()).toEqual(['organization', 'sources']);
    expect(files.get('organization/_template.md')).toBe(organizationTemplateFor('ko'));
    expect(ORGANIZATION_TEMPLATE.startsWith('# The shape of an organization document\n')).toBe(true);
    expect(ORGANIZATION_TEMPLATE.trimEnd().endsWith('## What never goes in')).toBe(false);
    expect(ORGANIZATION_TEMPLATE.trimEnd().split('\n').at(-1)).toBe('Write every line as if the person named in it will read it.');
    expect(ORGANIZATION_TEMPLATE).not.toMatch(/^kind:/m);
    expect(resolveBundledLaunch).not.toHaveBeenCalled();
    expect(result).toMatchObject({ markdownCreated: 0, firstFailure: null });
  });

  it('gives an organization folder its wiki template and still nothing made for code', async () => {
    const files = new Map<string, string>([['organization/_template.md', ORGANIZATION_TEMPLATE]]);
    const folders = new Set<string>();
    vi.mocked(resolveBundledLaunch).mockClear();
    await writeVaultStarter(folder(files, { pattern: null }, '', folders), 'en', { map: false, wiki: true, organization: true });

    expect([...files.keys()].sort()).toEqual(['organization/_template.md', 'wiki/_template.md']);
    expect([...folders].sort()).toEqual(['organization', 'sources', 'wiki']);
    expect(resolveBundledLaunch).not.toHaveBeenCalled();
  });
});
