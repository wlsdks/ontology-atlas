import type { VaultDoc } from '../../model/vault-manifest';
import type { FolderProject } from './project-of-row';

/** The note `project` is drawn from, or null while the folder's documents do not name it. */
export function noteOfProject(
  project: Pick<FolderProject, 'noteSlug'> | null | undefined,
  docs: readonly VaultDoc[],
): VaultDoc | null {
  return (project && docs.find((doc) => doc.slug === project.noteSlug)) ?? null;
}

/** The description a person or agent wrote in the frontmatter, else null. */
export function writtenDescription(doc: Pick<VaultDoc, 'frontmatter'>): string | null {
  const description = doc.frontmatter.description;
  return typeof description === 'string' && description.trim() ? description.trim() : null;
}
