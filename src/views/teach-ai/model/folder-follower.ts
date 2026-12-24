import { useEffect } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

// A type alone: the shell loads this file at every start, and the page's work only with the page.
import type { TeachFolder } from './teach-folder';

/** The work of every folder opened since the app started: what a person typed in one waits there. */
export const folders = new Map<string, TeachFolder>();

/** Mounted once in the shell: a run goes on without its page, and stops when another folder opens. */
export function TeachFolderFollower() {
  const { handle } = useLocalVaultState('handle');
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  useEffect(() => (rootPath === null ? undefined : () => folders.get(rootPath)?.leave()), [rootPath]);
  return null;
}
