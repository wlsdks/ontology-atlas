import { describe, expect, it } from 'vitest';

import { ORGANIZATION_TEMPLATE, ORGANIZATION_TEMPLATE_PATH, refreshOrganizationShapeFile } from './organization-template';

/** A folder over `files` (folder-relative path to text) that counts its writes and can refuse them. */
function folder(files: Map<string, string>, writes: string[], refuse = false, prefix = ''): FileSystemDirectoryHandle {
  const at = (child: string) => (prefix ? `${prefix}/${child}` : child);
  return {
    kind: 'directory',
    name: prefix || 'vault',
    async getDirectoryHandle(child: string) {
      return folder(files, writes, refuse, at(child));
    },
    async getFileHandle(child: string, options: { create?: boolean } = {}) {
      const path = at(child);
      if (!files.has(path) && !options.create) throw new DOMException(`File not found: ${path}`, 'NotFoundError');
      return {
        kind: 'file',
        name: child,
        async getFile() {
          return new File([files.get(path) ?? ''], child);
        },
        async createWritable() {
          if (refuse) throw new DOMException(`Write refused: ${path}`, 'NotAllowedError');
          let content = '';
          return {
            async write(chunk: string) { content += chunk; },
            async close() {
              files.set(path, content);
              writes.push(path);
            },
          };
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle;
}

describe('refreshOrganizationShapeFile', () => {
  it("writes the app's text into a folder whose shape file is absent", async () => {
    const files = new Map<string, string>([['sources/a.md', 'notes']]);
    const writes: string[] = [];
    expect(await refreshOrganizationShapeFile(folder(files, writes))).toBe('written');
    expect(files.get(ORGANIZATION_TEMPLATE_PATH)).toBe(ORGANIZATION_TEMPLATE);
    expect(writes).toEqual([ORGANIZATION_TEMPLATE_PATH]);
  });

  it('replaces a shape file with another text, and says it replaced one', async () => {
    const stale = ORGANIZATION_TEMPLATE.slice(0, ORGANIZATION_TEMPLATE.indexOf('#### A measure'));
    const files = new Map([[ORGANIZATION_TEMPLATE_PATH, stale]]);
    const writes: string[] = [];
    expect(await refreshOrganizationShapeFile(folder(files, writes))).toBe('replaced');
    expect(files.get(ORGANIZATION_TEMPLATE_PATH)).toBe(ORGANIZATION_TEMPLATE);
    expect(writes).toEqual([ORGANIZATION_TEMPLATE_PATH]);
  });

  it("leaves a shape file that is already the app's text untouched", async () => {
    const files = new Map([[ORGANIZATION_TEMPLATE_PATH, ORGANIZATION_TEMPLATE]]);
    const writes: string[] = [];
    expect(await refreshOrganizationShapeFile(folder(files, writes))).toBe('current');
    expect(writes).toEqual([]);
  });

  it('rejects when the write fails, leaving the file as it was', async () => {
    const files = new Map([[ORGANIZATION_TEMPLATE_PATH, 'an older shape']]);
    await expect(refreshOrganizationShapeFile(folder(files, [], true))).rejects.toThrow('Write refused');
    expect(files.get(ORGANIZATION_TEMPLATE_PATH)).toBe('an older shape');
  });
});
