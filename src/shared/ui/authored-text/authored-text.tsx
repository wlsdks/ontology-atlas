import { Fragment } from 'react';

import { authoredParts } from '@/shared/lib/concept-display/authored-text';

/**
 * One sentence from a document, read as words: names from backtick spans in the mono face, no other
 * Markdown marks. Inline only; the caller owns the block. `codeClassName` takes the mono face one type
 * step below the text around it, where the two faces read as the same size.
 */
export function AuthoredText({ text, codeClassName }: { text: string; codeClassName: string }) {
  return (
    <>
      {authoredParts(text).map((part, index) =>
        part.code ? (
          <code key={index} className={codeClassName}>{part.text}</code>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
