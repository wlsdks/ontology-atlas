/**
 * A mark that ends a sentence, with a closing quote or bracket after it; `3.2` and `plan.md` go on.
 * Japanese and Chinese leave no space after theirs.
 */
const SENTENCE_END = /[。！？]["'”’)」』]*|[.!?]["'”’)]*(?=\s|$|\[\[)/g;
/** The citations written right after a sentence belong to it. */
const CITATIONS = /^(?:\s*\[\[[^\]]+\]\])+/;
const NOT_PROSE = /^(#{1,6}\s|---+$|\||>|```)/;
const LIST_MARK = /^(?:[-*+]|\d+[.)])\s+/;

/**
 * The first sentence of an answer, with its citations: what stands in for one read elsewhere. An answer
 * that opens with a bare verdict ("No.") takes the cited sentence after it along, since that says of what.
 */
export function firstSentence(markdown: string): string {
  const line = markdown.split('\n').map((text) => text.trim()).find((text) => text !== '' && !NOT_PROSE.test(text));
  if (!line) return '';
  const text = line.replace(LIST_MARK, '');
  let first: string | null = null;
  for (const end of text.matchAll(SENTENCE_END)) {
    const at = end.index + end[0].length;
    // A mark inside a citation or a link ends nothing.
    if (text.lastIndexOf('[[', at - 1) > text.lastIndexOf(']]', at - 1)) continue;
    const said = text.slice(0, at) + (CITATIONS.exec(text.slice(at))?.[0] ?? '');
    if (said.includes('[[')) return said;
    if (first !== null) return first;
    first = said;
  }
  return first ?? text;
}
