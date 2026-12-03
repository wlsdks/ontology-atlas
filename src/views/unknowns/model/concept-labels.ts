import { deriveDisplayTitle } from '@/shared/lib/concept-display/derive-display-title';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';

export interface ConceptLabel {
  title: string;
  kind: string | null;
  /** The domain's slug as the document names it, or `null`. */
  domain: string | null;
}

/** What the list and detail call each concept, from the documents the app already holds. */
export function conceptLabels(
  docs: ReadonlyArray<{ slug: string; title: string; frontmatter: Record<string, unknown> }>,
  locale: string,
): Map<string, ConceptLabel> {
  const labels = new Map<string, ConceptLabel>();
  for (const doc of docs) {
    const kind = typeof doc.frontmatter.kind === 'string' ? doc.frontmatter.kind : null;
    const domain = typeof doc.frontmatter.domain === 'string' ? doc.frontmatter.domain.trim() || null : null;
    const title = resolveLocaleDisplayName(doc.frontmatter, locale, deriveDisplayTitle(doc.frontmatter, doc.title));
    labels.set(doc.slug, { title, kind, domain });
  }
  return labels;
}

/** A slug the folder holds no document for reads as its last segment. */
export function labelOf(labels: ReadonlyMap<string, ConceptLabel>, slug: string): ConceptLabel {
  return labels.get(slug) ?? { title: slug.split('/').at(-1) ?? slug, kind: null, domain: null };
}

/** A domain named by slug or by its last segment, as `domain:` is written either way. */
export function domainTitle(labels: ReadonlyMap<string, ConceptLabel>, domain: string): string {
  return (labels.get(domain) ?? labels.get(`domains/${domain}`))?.title ?? domain;
}
