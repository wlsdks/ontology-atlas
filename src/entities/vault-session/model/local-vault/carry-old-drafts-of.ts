import { carryOldDrafts } from '@/entities/docs-vault';
import { listRecentLocalFsHandles } from '@/entities/local-fs-handle';
import { folderNameOnDisk, folderPathOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { readStrictUtf8Text } from '@/shared/lib/vault-folder/strict-utf8-text';

const composed = (name: string) => name.normalize('NFC');
const lastPart = (path: string) => path.split(/[\\/]+/).filter(Boolean).at(-1) ?? path;

/** Before the opened folder is shown, so its editor waits for what an older version kept for it. */
export function carryOldDraftsOf(handle: FileSystemDirectoryHandle, files: ReadonlyMap<string, FileSystemFileHandle>): void {
  const folderPath = folderPathOnDisk(handle);
  // The map kept its drafts under the shown name, the documents under the folder's own.
  const names = [folderNameOnDisk(handle), handle.name].map(composed);
  carryOldDrafts({
    folderPath,
    names,
    isOnlyOneNamed: async () => {
      const others = (await listRecentLocalFsHandles()).filter((record) => composed(record.desktopRootPath ?? '') !== composed(folderPath));
      return !others.some((record) => names.includes(composed(record.name)) || names.includes(composed(lastPart(record.desktopRootPath ?? record.name))));
    },
    textOf: async (slug) => {
      const file = files.get(slug);
      // eslint-disable-next-line no-restricted-syntax -- a page that cannot be read is not known to be the draft's own, and that draft stays where it is
      return file ? readStrictUtf8Text(await file.getFile(), `${slug}.md`).catch(() => null) : null;
    },
  });
}
