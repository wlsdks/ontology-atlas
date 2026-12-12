import { Fragment } from 'react';

/** After these a path or a matcher may wrap: a folder, a word inside a name, or one tool of several. */
const BREAK_AFTER = /(?<=[/\-_|])/;

/**
 * A path, a script name or a matcher that wraps only after `/`, `-`, `_` or `|`; give its box
 * `[overflow-wrap:anywhere]` so a part longer than the line still fits rather than overflow.
 */
export function Breakable({ text }: { text: string }) {
  const parts = text.split(BREAK_AFTER);
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </>
  );
}

/** The wrapping a `Breakable` box takes: it never breaks inside a word unless the word is wider than the line. */
export const BREAKABLE = '[overflow-wrap:anywhere]';
