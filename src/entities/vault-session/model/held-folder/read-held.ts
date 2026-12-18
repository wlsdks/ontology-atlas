import {
  noteOfProject,
  type FolderProject,
  type VaultDoc,
  type VaultManifest,
  type VaultOntologyDerivation,
} from '@/entities/docs-vault';
import { heldFolderOf } from './held-open';

/** What a manifest no open made shows: a screen draws nothing Rust has not answered. */
const NO_ONTOLOGY: VaultOntologyDerivation = {
  nodes: [],
  edges: [],
  sourceConceptCount: 0,
  sourceKindCounts: {},
  warnings: [],
};
const NO_PROJECTS: readonly FolderProject[] = [];

/** The concepts and relations of the folder `manifest` was made from, as Rust sent them. */
export function ontologyOfManifest(manifest: VaultManifest): VaultOntologyDerivation {
  return heldFolderOf(manifest)?.ontology ?? NO_ONTOLOGY;
}

/** The projects of the folder `manifest` was made from, in the order of their notes. */
export function projectsOfManifest(manifest: VaultManifest): readonly FolderProject[] {
  return heldFolderOf(manifest)?.projects ?? NO_PROJECTS;
}

/** The project `slug` names and its note, or null when the folder has none. O(projects + notes). */
export function projectNoteOfManifest(
  manifest: VaultManifest | null,
  slug: string,
): { project: FolderProject; doc: VaultDoc } | null {
  const project = manifest && projectsOfManifest(manifest).find((row) => row.slug === slug);
  const doc = project && noteOfProject(project, manifest.docs);
  return doc ? { project, doc } : null;
}
