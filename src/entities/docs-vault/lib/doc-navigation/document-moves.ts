import type { VaultDoc } from '../../model/vault-manifest';

/** By folder (`documentDraftScope`), then by each name a document had: its slug and the id of its concept. */
const moves = new Map<string, Map<string, string>>();

/** The id of a concept is its kind and the last part of its slug, a project's the slug it declares, as Rust makes it. */
const idsOf = ({ slug, frontmatter }: Pick<VaultDoc, 'slug' | 'frontmatter'>) => [
  `${String(frontmatter.kind)}:${slug.slice(slug.lastIndexOf('/') + 1)}`,
  ...(frontmatter.kind === 'project' && typeof frontmatter.slug === 'string' ? [`project:${frontmatter.slug}`] : []),
];

/** A file got another name while Atlas is open. Addresses kept from before, as of the map that was left, still say the old one. */
export function noteDocumentMove(scope: string, document: Pick<VaultDoc, 'slug' | 'frontmatter'>, to: string): void {
  const ofFolder = moves.get(scope) ?? new Map<string, string>();
  moves.set(scope, ofFolder);
  for (const name of [to, ...idsOf({ slug: to, frontmatter: { kind: document.frontmatter.kind } })]) ofFolder.delete(name);
  for (const name of [document.slug, ...idsOf(document)]) ofFolder.set(name, to);
}

/** Where the document stands that had this slug or id, after all its moves; `null` where none is known. */
export function documentNow(scope: string, name: string): string | null {
  const ofFolder = moves.get(scope);
  const seen = new Set<string>();
  let at = ofFolder?.get(name) ?? null;
  for (let next = at; next !== null && !seen.has(next); next = ofFolder?.get(next) ?? null) {
    seen.add(next);
    at = next;
  }
  return at;
}
