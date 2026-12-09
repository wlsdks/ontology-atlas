import { DEFAULT_VAULT_PARENT_LABEL } from '@/features/docs-vault-local';

import type { NewFolderPlacedKind } from './use-new-folder';

/** Where a home folder is made, as the user sees it: the folder `ensureDefaultVaultParentDir` returns (`vault::location`). */
export const HOME_PARENT_LABEL = DEFAULT_VAULT_PARENT_LABEL;

/** The names a new folder starts from, as `default-vault-naming` gives them: a customer's organization is not the person's own ontology. */
export const DEFAULT_FOLDER_NAME: Record<NewFolderPlacedKind, string> = {
  organization: 'customer-organization',
  empty: 'my-ontology',
};

const MAX_NAME_LENGTH = 80;
/** Path separators, the macOS Finder's colon, and control characters cannot stand in a folder name. */
const FORBIDDEN_CHARACTER = /[/\\:\p{Cc}]/u;

export type FolderNameProblem = 'empty' | 'dot' | 'character' | 'long';

/** Why a typed name cannot become a folder, or null when it can. */
export function folderNameProblem(name: string): FolderNameProblem | null {
  const trimmed = name.trim();
  if (trimmed === '') return 'empty';
  if (trimmed.startsWith('.')) return 'dot';
  if (FORBIDDEN_CHARACTER.test(trimmed)) return 'character';
  if (trimmed.length > MAX_NAME_LENGTH) return 'long';
  return null;
}

/** Appends `-2`, `-3`, … while the name is taken, so an existing folder is never written into. O(n) per try. */
export function uniqueFolderName(existing: readonly string[], name: string): string {
  const taken = new Set(existing);
  if (!taken.has(name)) return name;
  let suffix = 2;
  while (taken.has(`${name}-${suffix}`)) suffix += 1;
  return `${name}-${suffix}`;
}
