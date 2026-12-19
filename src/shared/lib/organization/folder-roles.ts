import { nameOrder } from '../locale-text/text-order';

/** The folder roles live in (`organization-documents`, `DocumentType::Role`). */
const ROLES_DIR = 'organization/roles/';

/** A role of the folder: its slug and its title. */
export interface FolderRole {
  slug: string;
  title: string;
}

/**
 * The folder's roles, the seats a value can have been told by and a person can sit in, from the
 * documents the folder already lists: a `type: role` document in the roles folder, by title in `locale`. The
 * write checks the speaker again against the folder it reads, so a role this list keeps by
 * mistake is refused there.
 */
export function folderRoles(docs: ReadonlyArray<{ slug: string; title: string; frontmatter?: Record<string, unknown> | null }>, locale: string): FolderRole[] {
  const byName = nameOrder(locale);
  return docs
    .filter((doc) => {
      const name = doc.slug.slice(ROLES_DIR.length);
      return doc.slug.startsWith(ROLES_DIR) && name !== '' && !name.includes('/') && !name.startsWith('_') && doc.frontmatter?.type === 'role';
    })
    .map((doc) => ({ slug: doc.slug, title: doc.title || doc.slug.slice(ROLES_DIR.length) }))
    .sort((a, b) => byName(a.title, b.title));
}
