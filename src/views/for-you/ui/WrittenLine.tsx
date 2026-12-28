import { cn } from '@/shared/lib/cn';
import { authoredParts } from '@/shared/lib/concept-display/authored-text';

import { MONO, TERTIARY } from './stage-parts';

/** A path to a file: folders, then a name with an extension, with the lines it cites when it names them. */
const SOURCE_PATH = /^[^\s/]+(?:\/[^\s/]+)*\/([^\s/]+\.[A-Za-z0-9]+(?::[^\s/]+)?)$/;

interface LinePart {
  text: string;
  code: boolean;
  /** The whole path where `text` is only its file name. */
  path: string | null;
}

/**
 * A document's sentence in the parts it is drawn in: backtick code apart from prose, and a source
 * path in parentheses, which only cites the sentence, as its file name. Any other path is part of
 * the sentence and stays whole. O(n) in its characters.
 */
export function documentLineParts(text: string): LinePart[] {
  let depth = 0;
  return authoredParts(text).map((part) => {
    if (!part.code) {
      for (const character of part.text) depth = character === '(' ? depth + 1 : character === ')' ? Math.max(0, depth - 1) : depth;
      return { ...part, path: null };
    }
    const file = depth > 0 ? SOURCE_PATH.exec(part.text)?.[1] : undefined;
    return file ? { code: true, text: file, path: part.text } : { ...part, path: null };
  });
}

/** A dated mark: it never breaks inside, so it reads as one thing. */
export const STAMP = cn(MONO, TERTIARY, 'whitespace-nowrap');

/** `codeClassName` sets code one type step below the words around it, where the two faces read as one size. */
export function WrittenLine({ text, codeClassName }: { text: string; codeClassName: string }) {
  return documentLineParts(text).map((part, index) =>
    part.code ? (
      <code key={index} title={part.path ?? undefined} className={cn('font-mono', codeClassName)}>
        {part.text}
      </code>
    ) : (
      part.text
    ),
  );
}
