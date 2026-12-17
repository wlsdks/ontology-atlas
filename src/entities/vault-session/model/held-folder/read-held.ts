import {
  deriveOntologyFromVault,
  deriveProjectsFromVault,
  type FolderProject as Project,
  type VaultManifest,
  type VaultOntologyDerivation,
} from '@/entities/docs-vault';
import { heldFolderOf } from './held-open';

/**
 * The concepts and relations of the folder `manifest` was made from, as Rust sent them. The bundled
 * example, which no open made, is still derived here until its rows ship with it.
 */
export function ontologyOfManifest(manifest: VaultManifest): VaultOntologyDerivation {
  return heldFolderOf(manifest)?.ontology ?? deriveOntologyFromVault(manifest);
}

/** The projects of the folder `manifest` was made from, in the order of their notes. */
export function projectsOfManifest(manifest: VaultManifest): readonly Project[] {
  return heldFolderOf(manifest)?.projects ?? deriveProjectsFromVault(manifest);
}
