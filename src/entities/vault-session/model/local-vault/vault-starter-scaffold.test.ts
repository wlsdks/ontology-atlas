import { describe, expect, it, vi } from 'vitest';

import { bundledServerLaunch } from '@/shared/config';
import type { StarterShape } from '@/shared/lib/vault-folder/folder-contents';

vi.mock('./vault-sidecars', async (importActual) => ({
  ...(await importActual<typeof import('./vault-sidecars')>()),
  resolveBundledLaunch: vi.fn(async () => bundledServerLaunch('/Applications/Ontology Atlas.app/Contents/MacOS/omot-mcp')),
}));

import { starterScaffold } from '../../lib/starter-scaffold';
import { writeVaultStarter } from './vault-starter';

/** An empty folder that records every file written and every folder asked for, by vault-relative path. */
function recordingFolder(files: Set<string>, folders: Set<string>, prefix = ''): FileSystemDirectoryHandle {
  const at = (child: string) => (prefix ? `${prefix}/${child}` : child);
  return {
    kind: 'directory',
    name: prefix || 'vault',
    async getDirectoryHandle(child: string) {
      folders.add(at(child));
      return recordingFolder(files, folders, at(child));
    },
    async getFileHandle(child: string, options: { create?: boolean } = {}) {
      const path = at(child);
      if (!files.has(path) && !options.create) throw new DOMException(`File not found: ${path}`, 'NotFoundError');
      return {
        kind: 'file',
        name: child,
        async createWritable() {
          return { async write() {}, async close() { files.add(path); } };
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle;
}

const SHAPES: Record<string, StarterShape> = {
  organization: { map: false, wiki: false, organization: true },
  map: { map: true, wiki: false, organization: false },
  wiki: { map: false, wiki: true, organization: false },
  both: { map: true, wiki: true, organization: false },
};

describe('the starter scaffold', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    it(`names exactly the files and folders a ${name} starter writes`, async () => {
      const files = new Set<string>();
      const folders = new Set<string>();
      await writeVaultStarter(recordingFolder(files, folders), 'ko', shape);
      const scaffold = starterScaffold(shape);

      expect([...files].sort()).toEqual([...scaffold.concepts, ...scaffold.guides, ...scaffold.agentConfig].sort());
      const parents = new Set([...files].flatMap((path) => path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'))));
      expect([...folders].filter((folder) => !parents.has(folder)).sort()).toEqual(scaffold.folders.filter((folder) => !parents.has(folder)).sort());
    });
  }
});
