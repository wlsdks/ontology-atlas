import { isOrganizationDocumentSlug } from '@/shared/lib/vault-folder/vault-shape';

/** The seven types, in the order the shape lists them (`templates/organization/_template.md`). */
const ORGANIZATION_TYPES = ['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal'] as const;

export interface OrganizationDocumentCounts {
  total: number;
  /** Each `type:` the documents carry with how many do, the shape's seven first in its order. */
  byType: ReadonlyArray<{ type: string; count: number }>;
}

interface CountedDoc {
  slug: string;
  frontmatter?: Record<string, unknown> | null;
}

/** The furniture beside the documents (`_template.md`, `_log.md`) is not a document. */
function isFurniture(slug: string): boolean {
  return (slug.split('/').pop() ?? '').startsWith('_');
}

export function countOrganizationDocuments(docs: ReadonlyArray<CountedDoc>): OrganizationDocumentCounts {
  const counts = new Map<string, number>();
  let total = 0;
  for (const doc of docs) {
    if (!isOrganizationDocumentSlug(doc.slug) || isFurniture(doc.slug)) continue;
    total += 1;
    const type = doc.frontmatter?.type;
    if (typeof type !== 'string' || type.trim() === '') continue;
    counts.set(type.trim(), (counts.get(type.trim()) ?? 0) + 1);
  }
  const rank = (type: string) => {
    const at = (ORGANIZATION_TYPES as ReadonlyArray<string>).indexOf(type);
    return at === -1 ? ORGANIZATION_TYPES.length : at;
  };
  const byType = [...counts]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => rank(a.type) - rank(b.type) || a.type.localeCompare(b.type));
  return { total, byType };
}
