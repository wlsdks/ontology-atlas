import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';

/** Folders the app keeps on its list with what it holds of them, by whether a newer Atlas keeps that list. */
export class FoldersNotForgotten extends Error {
  readonly onNewerList: readonly LocalFsHandleRecord[];
  readonly others: readonly LocalFsHandleRecord[];

  constructor({ onNewerList, others }: Pick<FoldersNotForgotten, 'onNewerList' | 'others'>) {
    super('folders were not taken off the list');
    this.name = 'FoldersNotForgotten';
    this.onNewerList = onNewerList;
    this.others = others;
  }
}

/** Which list of `FoldersNotForgotten` a refused removal is in; null when the folder is off the app's list. */
export function stillListed(error: unknown): 'onNewerList' | 'others' | null {
  switch (parseNativeError(error).code) {
    case 'folder-list-newer':
      return 'onNewerList';
    case 'folder-list-not-saved':
    case 'folder-traces-not-deleted':
      return 'others';
    default:
      return null;
  }
}
