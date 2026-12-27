import { isNotFoundError } from '@/shared/lib/vault-folder/not-found';

import { pageIdentity } from './pass-pages';

async function isMissing(vault: FileSystemDirectoryHandle, path: string): Promise<boolean> {
  try {
    const parts = path.split('/');
    const name = parts.pop() ?? '';
    let directory = vault;
    for (const part of parts) directory = await directory.getDirectoryHandle(part);
    await directory.getFileHandle(name);
    return false;
  } catch (error) {
    return isNotFoundError(error);
  }
}

export function readOrMissing(vault: FileSystemDirectoryHandle, read: (path: string) => Promise<string | null>) {
  return async (path: string): Promise<string | null> => {
    try {
      return await read(path);
    } catch (error) {
      if (await isMissing(vault, path)) return null;
      throw error;
    }
  };
}

/** Every wiki page as it stands, none reached through a link. */
export async function readPassPages(
  vault: FileSystemDirectoryHandle,
  linksIn: (directory: string) => Promise<string[]>,
): Promise<{ path: string; text: string | null }[]> {
  if ((await linksIn('')).some((link) => pageIdentity(link) === 'wiki')) return [];
  const pages: { path: string; text: string | null }[] = [];
  const walk = async (directory: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, entry] of (directory as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (name.startsWith('.')) continue;
      const path = `${prefix}/${name}`;
      if (entry.kind === 'directory') await walk(entry as FileSystemDirectoryHandle, path);
      else if (name.toLowerCase().endsWith('.md')) {
        pages.push({ path, text: await (entry as FileSystemFileHandle).getFile().then((file) => file.text(), () => null) });
      }
    }
  };
  try {
    await walk(await vault.getDirectoryHandle('wiki'), 'wiki');
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }
  return pages;
}
