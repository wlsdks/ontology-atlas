import { passageLabelFor, passageLabelText, type LibraryTranslate } from './passage-label';

/** A file name's extension: letters and digits after its last dot, with a letter among them, so `v1.2` keeps its end. */
const EXTENSION = /^(.+)\.(?=\d*[a-z])[a-z\d]{1,8}$/iu;
/** A citation this long or shorter never breaks inside; a longer one may wrap at its spaces. */
const UNBROKEN_LENGTH = 34;

const fileOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const isDigit = (character: string | undefined) => character !== undefined && /\d/u.test(character);

/** A file's name as a person reads it: `-` and `_` are spaces, except inside a number or a date. */
function readable(name: string): string {
  const spaced = name.replace(/[-_]/gu, (mark, at: number) => (isDigit(name[at - 1]) && isDigit(name[at + 1]) ? mark : ' '));
  return spaced.replace(/\s+/gu, ' ').trim() || name;
}

const withoutExtension = (file: string) => EXTENSION.exec(file)?.[1] ?? file;

/**
 * What a cited file is called in a sentence: its name without the extension. The extension stays when
 * another cited file has the same name in another format, and as many folders lead it as tell it from a
 * cited file of the same name elsewhere.
 */
export function citedFileName(path: string, cited: readonly string[]): string {
  const own = path.normalize('NFC');
  const file = fileOf(own);
  const name = readable(withoutExtension(file));
  const twins = cited.map((one) => one.normalize('NFC')).filter((one) => one !== own && readable(withoutExtension(fileOf(one))) === name);
  if (twins.length === 0) return name;
  const said = twins.some((one) => fileOf(one) !== file) ? file : name;
  const namesakes = twins.filter((one) => fileOf(one) === file);
  const segments = own.split('/');
  let folders = 0;
  while (folders < segments.length - 1 && namesakes.some((one) => one.endsWith(`/${segments.slice(-1 - folders).join('/')}`))) folders += 1;
  return [...segments.slice(segments.length - 1 - folders, -1), said].join('/');
}

/**
 * The page's own source: the entry of `sources:` whose file name without its extension is the page's
 * own name. An answer, a report and a chat have none.
 */
export function ownSourceOf(slug: string, sources: unknown): string | null {
  const page = fileOf(slug.normalize('NFC'));
  const listed = Array.isArray(sources) ? sources : [sources];
  return listed.find((path): path is string => typeof path === 'string' && withoutExtension(fileOf(path.normalize('NFC'))) === page) ?? null;
}

/** Every file a Markdown text cites, by NFC path, in the order of first citation. */
export function citedSourcePaths(markdown: string): string[] {
  const paths = [...markdown.matchAll(/\[\[src:([^\]#|]+)/gu)].map((match) => match[1]!.trim().normalize('NFC'));
  return [...new Set(paths)];
}

interface CitationNeighbours {
  /** The page's own source, or null where the text has none. */
  ownSource: string | null;
  /** The file of the citation that stands directly before this one, with no word between; else null. */
  directlyAfter: string | null;
  /** Every file the text cites, so two of the same name stay apart. */
  cited: readonly string[];
}

/**
 * What a `[[src:…]]` citation says, the same wherever it stands: the page's own source and the place
 * in it, another file's name and the place, or the place alone directly after one of the same file.
 */
export function citationWords(
  citation: { path: string; anchor?: string },
  { ownSource, directlyAfter, cited }: CitationNeighbours,
  t: LibraryTranslate,
): string {
  const path = citation.path.normalize('NFC');
  const place = citationPlace(citation, t);
  if (place !== null && directlyAfter?.normalize('NFC') === path) return place;
  if (ownSource?.normalize('NFC') === path) return place === null ? t('citation.own') : t('citation.ownAt', { place });
  const name = citedFileName(path, cited);
  return place === null ? name : t('citation.at', { name, place });
}

/** The place alone, as accessible names say it; `null` for a citation of a whole file. */
export function citationPlace({ path, anchor }: { path: string; anchor?: string }, t: LibraryTranslate): string | null {
  return anchor ? passageLabelText(passageLabelFor(anchor, [], path), anchor, t) : null;
}

/** Whether a citation's words keep to one line. */
export const isUnbroken = (words: string) => words.length <= UNBROKEN_LENGTH;
