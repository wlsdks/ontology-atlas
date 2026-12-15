import type { CitedParagraph } from '@/features/vault-agent';

import { conceptTitle, type ConceptName } from './concept-names';

/** A citation travels through Markdown as a link to this fragment; the renderer draws it as a chip. */
export const CITATION_HREF_PREFIX = '#atlas-concept=';

const CITATION_PATTERN = /\[\[([^[\]]+)\]\]/g;
const LINK_TEXT_SPECIALS = /[\\[\]]/g;

/** The concept a citation link names, or null for any other link. */
export function citedSlugOf(href: string | undefined): string | null {
  if (!href?.startsWith(CITATION_HREF_PREFIX)) return null;
  try {
    return decodeURIComponent(href.slice(CITATION_HREF_PREFIX.length));
  } catch {
    return null;
  }
}

/**
 * An answer's paragraphs as one Markdown text: each `[[name]]` the agent read becomes a link titled
 * as the map titles it; a name it never read stays plain text, since a chip would lead nowhere.
 * O(text + citations per match).
 */
export function answerMarkdown(paragraphs: readonly CitedParagraph[], names: ReadonlyMap<string, ConceptName>): string {
  return paragraphs
    .map((paragraph) =>
      paragraph.text.replace(CITATION_PATTERN, (_match, inner: string) => {
        const raw = inner.trim();
        const slug = paragraph.citations.find((cited) => cited === raw || cited.endsWith(`/${raw}`));
        if (!slug) return raw;
        const title = conceptTitle(names, slug).replace(LINK_TEXT_SPECIALS, (special) => `\\${special}`);
        return `[${title}](${CITATION_HREF_PREFIX}${encodeURIComponent(slug)})`;
      }),
    )
    .join('\n\n');
}
