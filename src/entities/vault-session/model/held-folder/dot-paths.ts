import type { VaultPathChange } from '@/shared/lib/vault-folder/vault-change-batch';

/** The hidden paths a watcher batch names, such as a file under `.ontology-atlas/`. */
export function dotPathsOf(changes: readonly VaultPathChange[]): string[] {
  return changes
    .map((change) => change.path.normalize('NFC'))
    .filter((path) => path.split('/').some((part) => part.startsWith('.')));
}
