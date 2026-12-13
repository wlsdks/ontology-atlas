import { dropUnderscoreEmphasis } from '@/shared/lib/vault-document/parse-frontmatter';

export interface AuthoredPart {
  /** A backtick span: a name or a path, kept exactly as written. */
  code: boolean;
  text: string;
}

const WIKILINK = /\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g;
const LINK = /\[([^[\]]+)\]\([^()\s]*\)/g;
/** `**` at a word's edge; the one inside a glob such as `src/**\/x` stays. */
const STRONG = /(?<![/\w])\*\*(?=\S)|(?<=[^\s/])\*\*(?![/\w])/g;
const EMPHASIS = /(?<![\p{L}\p{N}*/])\*(?=[^\s*])([^*\n]{0,400}[^\s*])\*(?![\p{L}\p{N}*])/gu;

function proseWords(text: string): string {
  return dropUnderscoreEmphasis(
    text
      .replace(WIKILINK, (_, target: string, label?: string) =>
        (label ?? target.split('#')[0].split('/').pop() ?? target).trim(),
      )
      .replace(LINK, '$1')
      .replace(STRONG, '')
      .replace(EMPHASIS, '$1'),
  );
}

/**
 * One authored sentence as a reader should meet it: words without Markdown marks, and names from
 * backtick spans apart so a surface can set them in the mono face. An unmatched backtick stays text.
 * For display only: an editor shows the raw text, or saving would strip the marks.
 */
export function authoredParts(text: string): AuthoredPart[] {
  const pieces = text.split('`');
  // An even count of pieces means one backtick was never closed: it and the last piece stay text.
  const closed = pieces.length % 2 === 1 ? pieces.length : pieces.length - 1;
  return pieces
    .map((piece, index) =>
      index < closed && index % 2 === 1
        ? { code: true, text: piece }
        : { code: false, text: `${index >= closed ? '`' : ''}${proseWords(piece)}` },
    )
    .filter((part) => part.text !== '');
}

/** The same sentence as plain words, for a label that cannot hold markup. */
export function authoredWords(text: string): string {
  return authoredParts(text).map((part) => part.text).join('');
}
