import { buildLocalManifestWithEntries, type LocalVaultBuild } from './build-local-manifest';

/** The whole build without its entries, read `readConcurrency` files at a time (the app's pool by default). */
export async function buildLocalManifest(
  root: FileSystemDirectoryHandle,
  readConcurrency?: number,
): Promise<LocalVaultBuild> {
  return (await buildLocalManifestWithEntries(root, undefined, readConcurrency)).build;
}
