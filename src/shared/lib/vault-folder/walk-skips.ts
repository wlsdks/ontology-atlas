/**
 * Folders no vault walk enters besides hidden ones: what a package manager or a build writes. The
 * walk itself is Rust's (`confined-files`, `vault_walk.rs`); this copy only keeps a folder list
 * from offering what the walk never reads (`vault-walk-rules.contract.test.ts`).
 */
const PRUNE_BY_NAME = new Set(['node_modules', 'out', 'build', 'dist']);

export function isPrunedDirName(name: string): boolean {
  return PRUNE_BY_NAME.has(name);
}

/** Whether a vault walk leaves the folder named `name` unentered: hidden, or pruned by name. */
export function vaultWalkSkipsFolder(name: string): boolean {
  return name.startsWith('.') || PRUNE_BY_NAME.has(name);
}
