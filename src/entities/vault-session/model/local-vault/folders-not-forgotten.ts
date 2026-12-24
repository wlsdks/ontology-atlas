import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';

/**
 * What a removal left to say: the folders the app keeps on its list with what it holds of them, by
 * whether a newer Atlas keeps that list, and those off the list whose permission Atlas could not find.
 */
export class FoldersNotForgotten extends Error {
  readonly onNewerList: readonly LocalFsHandleRecord[];
  readonly others: readonly LocalFsHandleRecord[];
  readonly permissionNotFound: readonly LocalFsHandleRecord[];

  constructor({ onNewerList, others, permissionNotFound = [] }: Pick<FoldersNotForgotten, 'onNewerList' | 'others'> & Partial<Pick<FoldersNotForgotten, 'permissionNotFound'>>) {
    super('folders were not taken off the list');
    this.name = 'FoldersNotForgotten';
    this.onNewerList = onNewerList;
    this.others = others;
    this.permissionNotFound = permissionNotFound;
  }
}

/** Which list of `FoldersNotForgotten` a refused removal is in; null when there is nothing to say of it. */
export function leftOver(error: unknown): 'onNewerList' | 'others' | 'permissionNotFound' | null {
  switch (parseNativeError(error).code) {
    case 'folder-list-newer':
      return 'onNewerList';
    case 'folder-list-not-saved':
    case 'folder-traces-not-deleted':
      return 'others';
    case 'folder-permission-not-found':
      return 'permissionNotFound';
    default:
      return null;
  }
}
