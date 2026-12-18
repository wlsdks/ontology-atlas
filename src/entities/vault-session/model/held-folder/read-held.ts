import {
  deriveOntologyFromVault,
  deriveProjectsFromVault,
  type FolderProject as Project,
  type VaultManifest,
  type VaultOntologyDerivation,
} from '@/entities/docs-vault';
import { heldFolderOf } from './held-open';

/**
 * The concepts and relations of the folder `manifest` was made from, as Rust sent them. Every
 * manifest the session holds comes from an open, the bundled example's included; one no open made
 * (a test's or a fixture's) is still derived here.
 */
export function ontologyOfManifest(manifest: VaultManifest): VaultOntologyDerivation {
  return heldFolderOf(manifest)?.ontology ?? deriveOntologyFromVault(manifest);
}

/** The projects of the folder `manifest` was made from, in the order of their notes. */
export function projectsOfManifest(manifest: VaultManifest): readonly Project[] {
  return heldFolderOf(manifest)?.projects ?? deriveProjectsFromVault(manifest);
}
