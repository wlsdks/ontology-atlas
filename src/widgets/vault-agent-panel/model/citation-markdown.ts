import { wikiLinksOutsideCode, type CitedParagraph, type OpenFence } from '@/features/vault-agent';

import { conceptTitle, type ConceptName } from './concept-names';

/** A citation travels through Markdown as a link to this fragment; the renderer draws it as a chip. */
export const CITATION_HREF_PREFIX = '#atlas-concept=';

const LINK_TEXT_SPECIALS = /[\\[\]]/g;

/**
 * The concept a citation link names, or null for any other link and for one naming a concept the
 * answer did not cite: the model can write a citation link itself, and that must not become a chip.
 */
export function citedSlugOf(href: string | undefined, cited: ReadonlySet<string>): string | null {
  if (!href?.startsWith(CITATION_HREF_PREFIX)) return null;
  try {
    const slug = decodeURIComponent(href.slice(CITATION_HREF_PREFIX.length));
    return cited.has(slug) ? slug : null;
  } catch {
    return null;
  }
}

/** Every concept an answer's paragraphs cite. */
export function citedSlugsOf(paragraphs: readonly CitedParagraph[]): ReadonlySet<string> {
  return new Set(paragraphs.flatMap((paragraph) => paragraph.citations));
}

/**
 * An answer's paragraphs as one Markdown text: each `[[name]]` the agent read becomes a link titled
 * as the map titles it; a name it never read stays plain text, since a chip would lead nowhere. A
 * `[[name]]` inside code stays as written. O(text + citations per link).
 */
export function answerMarkdown(paragraphs: readonly CitedParagraph[], names: ReadonlyMap<string, ConceptName>): string {
  let openFence: OpenFence | null = null;
  return paragraphs
    .map((paragraph) => {
      const scanned = wikiLinksOutsideCode(paragraph.text, openFence);
      openFence = scanned.openFence;
      let out = '';
      let from = 0;
      for (const link of scanned.links) {
        const raw = link.name.trim();
        const slug = paragraph.citations.find((cited) => cited === raw || cited.endsWith(`/${raw}`));
        out += paragraph.text.slice(from, link.start);
        if (slug) {
          const title = conceptTitle(names, slug).replace(LINK_TEXT_SPECIALS, (special) => `\\${special}`);
          out += `[${title}](${CITATION_HREF_PREFIX}${encodeURIComponent(slug)})`;
        } else {
          out += raw;
        }
        from = link.end;
      }
      return out + paragraph.text.slice(from);
    })
    .join('\n\n');
}
