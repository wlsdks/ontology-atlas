import type { VaultDoc } from '@/entities/docs-vault';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';

const MENTION_CANDIDATE_LIMIT = 8;

/**
 * The documents an `@` mention offers: the first few for a bare `@`, else those whose title,
 * slug or name in `locale`, the one the list shows, contains the query. The document being edited is never offered.
 */
export function matchMentionCandidates(
  allDocs: readonly VaultDoc[],
  query: string,
  editingSlug: string,
  locale: string,
): VaultDoc[] {
  const q = query.toLowerCase();
  if (!q) return allDocs.filter((d) => d.slug !== editingSlug).slice(0, MENTION_CANDIDATE_LIMIT);
  return allDocs
    .filter(
      (d) =>
        d.slug !== editingSlug &&
        [d.title, d.slug, resolveLocaleDisplayName(d.frontmatter, locale, d.title)].some((name) =>
          name.toLowerCase().includes(q),
        ),
    )
    .slice(0, MENTION_CANDIDATE_LIMIT);
}

/** The next index in a list that wraps at both ends; `step` is 1 or -1. */
export function cycleIndex(index: number, step: 1 | -1, length: number): number {
  return (index + step + length) % length;
}
