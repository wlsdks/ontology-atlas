import { citationWords, isUnbroken } from './citation-words';
import type { LibraryTranslate } from './passage-label';
import { decodeWikilinkSlug, parseWikilinkHref, splitWikilinks } from './source-citation';

/** The part of a Markdown tree a reader's tree step reads and writes. */
export interface MarkdownNode {
  type: string;
  depth?: number;
  value?: string;
  url?: string;
  children?: MarkdownNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

/** A longer word before a citation may stand on the row above it. */
const JOINED_WORD_LENGTH = 14;
const MARKS_WORDS = new Set(['strong', 'emphasis', 'delete']);
const CLOSING_MARKS = /^[.,;:!?)\]}…。、，；：！？）」』]+/u;

const text = (value: string): MarkdownNode => ({ type: 'text', value });
export const isBlank = (node: MarkdownNode) => node.type === 'text' && (node.value ?? '').trim() === '';

/** What a link the wikilink rewrite wrote points to, decoded, or null for any other node. */
function citedIn(node: MarkdownNode): { path: string; anchor?: string; labelled: boolean } | null {
  if (node.type !== 'link' || !node.url) return null;
  const href = parseWikilinkHref(node.url);
  const slug = href ? decodeWikilinkSlug(href.rawSlug) : '';
  if (!href || !slug.startsWith('src:')) return null;
  return {
    path: slug.slice('src:'.length),
    anchor: href.rawAnchor ? decodeWikilinkSlug(href.rawAnchor) : undefined,
    labelled: href.labelled,
  };
}

/** The file a citation node cites, or null for any other node. */
export const citedPathOf = (node: MarkdownNode): string | null => citedIn(node)?.path ?? null;

/** Takes the last word off the text read so far, with the emphasis around it; null when it is long or no word. */
function takeLastWord(before: MarkdownNode[]): MarkdownNode | null {
  while (before.length > 0 && isBlank(before.at(-1)!)) before.pop();
  const last = before.at(-1);
  if (!last) return null;
  if (last.type === 'text') {
    const trimmed = (last.value ?? '').trimEnd();
    const word = /\S+$/u.exec(trimmed)![0];
    const isJoined = word.length <= JOINED_WORD_LENGTH;
    before[before.length - 1] = { ...last, value: isJoined ? trimmed.slice(0, -word.length) : trimmed };
    return isJoined ? text(word) : null;
  }
  if (!MARKS_WORDS.has(last.type) || !last.children) return null;
  const inner = [...last.children];
  const word = takeLastWord(inner);
  before[before.length - 1] = { ...last, children: inner };
  return word && { ...last, children: [word] };
}

const together = (children: MarkdownNode[]): MarkdownNode => ({
  type: 'citationGroup',
  children,
  data: { hName: 'span', hProperties: { className: ['whitespace-nowrap'], dataCitationGroup: '' } },
});

/**
 * Makes links of the source citations and wiki pages written in a text nobody rewrote first, as an
 * agent's message is. Read from the parsed tree, so one inside code stays as written; any other
 * `[[name]]` stays text.
 */
export function linkWikiAddresses() {
  const visit = (node: MarkdownNode) => {
    if (!node.children || node.type === 'link') return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== 'text' || !child.value?.includes('[[')) {
        visit(child);
        return [child];
      }
      return splitWikilinks(child.value).map((piece): MarkdownNode => {
        if (typeof piece === 'string') return text(piece);
        const slug = decodeWikilinkSlug(parseWikilinkHref(piece.href)!.rawSlug);
        if (slug.startsWith('src:') || slug.startsWith('wiki/')) return { type: 'link', url: piece.href, children: [text(piece.text)] };
        return text(`[[${piece.text}]]`);
      });
    });
  };
  return visit;
}

interface CitationTreeOptions {
  /** The page's own source, or null where the text has none. */
  ownSource: string | null;
  /** Files cited in parts of the same text this tree does not hold. */
  citedElsewhere?: readonly string[];
  /** False leaves each sentence one piece of text, for a reader that marks a searched phrase in it. */
  keepsWithWord?: boolean;
  t: LibraryTranslate;
}

/**
 * Words every source citation of a Markdown tree after the wikilink rewrite, and sets it in its
 * sentence: the last word and the citation after it keep to one line, and so do a citation and the
 * mark that closes the sentence behind it. The `a` renderer draws and guards the press.
 */
export function sourceCitations({ ownSource, citedElsewhere = [], keepsWithWord = true, t }: CitationTreeOptions) {
  const say = (node: MarkdownNode, directlyAfter: string | null, cited: readonly string[]) => {
    const citation = citedIn(node)!;
    const label = node.children?.length === 1 && node.children[0]!.type === 'text' ? node.children[0]!.value ?? '' : null;
    const words = citation.labelled ? label : citationWords(citation, { ownSource, directlyAfter, cited }, t);
    const whole = words !== null && isUnbroken(words);
    const shown = words === null ? node.children : [text(whole ? words.replace(/ /gu, '\u00a0') : words)];
    return {
      whole,
      node: { ...node, children: shown, data: { hProperties: directlyAfter === null ? {} : { dataCitationNext: '' } } },
    };
  };

  const settle = (children: readonly MarkdownNode[], cited: readonly string[]): MarkdownNode[] => {
    const settled: MarkdownNode[] = [];
    let at = 0;
    while (at < children.length) {
      if (citedPathOf(children[at]!) === null) {
        settled.push(children[at]!);
        at += 1;
        continue;
      }
      const run = [children[at]!];
      at += 1;
      for (let next = at; next < children.length; next += 1) {
        if (isBlank(children[next]!)) continue;
        if (citedPathOf(children[next]!) === null) break;
        run.push(children[next]!);
        at = next + 1;
      }
      const said = run.map((node, index) => say(node, index === 0 ? null : citedPathOf(run[index - 1]!), cited));
      const word = keepsWithWord && said[0]!.whole ? takeLastWord(settled) : null;
      const pieces = said.map(({ node }, index) => (index === 0 && word ? [word, node] : [node]));
      const following = children[at];
      const closing = following?.type === 'text' ? CLOSING_MARKS.exec(following.value ?? '')?.[0] : undefined;
      if (closing && said.at(-1)!.whole) pieces.at(-1)!.push(text(closing));
      pieces.forEach((piece, index) => {
        if (index > 0) settled.push(text(' '));
        settled.push(piece.length === 1 ? piece[0]! : together(piece));
      });
      if (closing && said.at(-1)!.whole) {
        settled.push({ ...following, value: following!.value!.slice(closing.length) } as MarkdownNode);
        at += 1;
      }
    }
    return settled;
  };

  return (tree: MarkdownNode) => {
    const here = new Set<string>(citedElsewhere);
    const gather = (node: MarkdownNode) => {
      const path = citedPathOf(node);
      if (path !== null) here.add(path.normalize('NFC'));
      else node.children?.forEach(gather);
    };
    gather(tree);
    if (here.size === 0) return;
    const cited = [...here];
    const visit = (node: MarkdownNode) => {
      if (!node.children || node.type === 'link') return;
      node.children.forEach(visit);
      if (node.children.some((child) => citedPathOf(child) !== null)) node.children = settle(node.children, cited);
    };
    visit(tree);
  };
}
