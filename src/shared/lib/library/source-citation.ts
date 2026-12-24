import { WIKI_CITATION_PATTERN } from './wiki-page-schema';

/**
 * The wikilink sentinel must look like a query. `react-markdown` removes unknown
 * URL schemes, while a query survives its URL sanitiser.
 */
export const WIKILINK_SENTINEL = '?wikilink=';

/** Keep markdown link destinations unambiguous while leaving decoding to the renderer. */
function encodeWikilinkPart(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Marks a wikilink whose author wrote no `|label`. Its text is then the target itself, which
 * for a `[[src:…]]` citation is an address (`src:sources/budget.md#l5`), not words — so the
 * renderer has to know the text is only a stand-in. An encoded slug never contains a bare
 * `&`, so the mark cannot collide with one.
 */
const UNLABELLED_MARK = '&unlabelled';

const WIKILINK = /\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g;

function wikilinkHref(target: string, isLabelled: boolean): string {
  const [rawSlug, rawAnchor] = target.trim().split('#');
  const slug = decodeWikilinkSlug(rawSlug);
  const anchor = rawAnchor ? decodeWikilinkSlug(rawAnchor) : undefined;
  return `${WIKILINK_SENTINEL}${encodeWikilinkPart(slug)}${isLabelled ? '' : UNLABELLED_MARK}${anchor ? `#${encodeWikilinkPart(anchor)}` : ''}`;
}

/** Turn Obsidian-style wikilinks into markdown links that ReactMarkdown can render. */
export function rewriteWikilinks(markdown: string): string {
  return markdown.replace(WIKILINK, (_, target: string, label?: string) =>
    `[${(label ?? target).trim()}](${wikilinkHref(target, label !== undefined)})`);
}

/** The same links as `rewriteWikilinks` writes, found in text that is already parsed, with the text around them. */
export function splitWikilinks(text: string): Array<string | { text: string; href: string }> {
  const pieces: Array<string | { text: string; href: string }> = [];
  let from = 0;
  for (const match of text.matchAll(WIKILINK)) {
    const [whole, target, label] = match;
    if (match.index > from) pieces.push(text.slice(from, match.index));
    pieces.push({ text: (label ?? target!).trim(), href: wikilinkHref(target!, label !== undefined) });
    from = match.index + whole.length;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return pieces;
}

export interface WikilinkHref {
  /** The target before `#`, still percent-encoded as the markdown renderer hands it over. */
  rawSlug: string;
  /** The part after `#`, still percent-encoded. */
  rawAnchor?: string;
  /** `false` when the author wrote no `|label`, so the link's text is the target itself. */
  labelled: boolean;
}

/**
 * Read back a destination `rewriteWikilinks` wrote. Every renderer of the rewritten Markdown
 * parses it here, so the unlabelled mark is stripped before a slug is resolved.
 */
export function parseWikilinkHref(href: string): WikilinkHref | null {
  if (!href.startsWith(WIKILINK_SENTINEL)) return null;
  const spec = href.slice(WIKILINK_SENTINEL.length);
  const hash = spec.indexOf('#');
  const head = hash < 0 ? spec : spec.slice(0, hash);
  const rawAnchor = hash < 0 ? undefined : spec.slice(hash + 1);
  const labelled = !head.endsWith(UNLABELLED_MARK);
  return {
    rawSlug: labelled ? head : head.slice(0, -UNLABELLED_MARK.length),
    rawAnchor: rawAnchor || undefined,
    labelled,
  };
}

/** Decode one wikilink segment and use the filesystem-safe NFC representation. */
export function decodeWikilinkSlug(raw: string): string {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // A truncated percent sequence must not prevent the document from rendering.
  }
  return decoded.normalize('NFC');
}

const CITED_PATH = new RegExp(WIKI_CITATION_PATTERN, 'g');

/** Every citation in the text with its path composed (NFC), as the folder lists a file whatever form its disk keeps. */
export function composeCitedPaths(text: string): string {
  return text.replace(CITED_PATH, (_whole, path: string, anchor: string) => `[[src:${path.trim().normalize('NFC')}#${anchor}]]`);
}

/** Preserve the exact path supplied by the parent while matching citations by NFC. */
export function normalizeOriginalPaths(
  paths: ReadonlySet<string> | undefined,
): ReadonlyMap<string, string> | undefined {
  if (paths === undefined) return undefined;
  return new Map(
    [...paths].map((path) => [path.normalize('NFC'), path] as const),
  );
}

/** Resolve only an allow-listed, non-traversing path inside the source namespace. */
function resolveKnownOriginalPath(
  sourcePath: string,
  knownPaths: ReadonlyMap<string, string>,
): string | null {
  if (!sourcePath.startsWith('sources/')) return null;
  const segments = sourcePath.split('/');
  if (
    segments.some(
      (segment) =>
        !segment || segment === '.' || segment === '..' || segment.includes('\\'),
    )
  ) {
    return null;
  }
  return knownPaths.get(sourcePath.normalize('NFC')) ?? null;
}

type SourceCitationStatus = 'known' | 'missing' | 'unavailable';

export interface SourceCitationResolution {
  /** The decoded citation path used in status copy and missing-source reports. */
  rawPath: string;
  anchor?: string;
  /** The exact path from the parent allow-list when status is `known`. */
  path: string | null;
  status: SourceCitationStatus;
}

/**
 * A source is missing only when the parent supplied both an allow-list and a navigator; otherwise
 * it is unavailable. `null` for ordinary wikilinks.
 */
export function resolveSourceCitation(
  rawWikiSlug: string,
  rawAnchor: string | undefined,
  knownPaths: ReadonlyMap<string, string> | undefined,
  canNavigate: boolean,
): SourceCitationResolution | null {
  const wikiSlug = decodeWikilinkSlug(rawWikiSlug);
  if (!wikiSlug.startsWith('src:')) return null;

  const rawSourcePath = wikiSlug.slice('src:'.length);
  const anchor = rawAnchor ? decodeWikilinkSlug(rawAnchor) : undefined;
  const navigationAvailable = knownPaths !== undefined && canNavigate;
  const path = navigationAvailable
    ? resolveKnownOriginalPath(rawSourcePath, knownPaths)
    : null;

  return {
    rawPath: rawSourcePath,
    anchor,
    path,
    status: !navigationAvailable ? 'unavailable' : path ? 'known' : 'missing',
  };
}
