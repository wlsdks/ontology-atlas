import type { VaultDoc } from '../../model/vault-manifest';

type Known = Pick<VaultDoc, 'slug' | 'title' | 'mtime' | 'frontmatter'>;

const uidOf = ({ frontmatter }: Known) => (typeof frontmatter?.uid === 'string' ? frontmatter.uid.trim() : '');

/**
 * Where the file of a document that left the folder stands now, renamed or moved outside the app; null
 * when it is gone. Its uid says so. A page without one is known by its title and the time its text was
 * written, which a rename leaves as it was; two that fit answer neither.
 */
export function movedDocument<Doc extends Known>(left: Known, docs: readonly Doc[]): Doc | null {
  const uid = uidOf(left);
  const fits = docs.filter((doc) =>
    doc.slug !== left.slug && (uid ? uidOf(doc) === uid : !uidOf(doc) && left.mtime !== undefined && doc.mtime === left.mtime && doc.title === left.title));
  return fits.length === 1 ? fits[0]! : null;
}
