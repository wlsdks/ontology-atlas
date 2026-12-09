import { Fragment } from 'react';

import styles from './unknowns-pipeline.module.css';

/**
 * A recorded line with its backtick spans set in the mono face, as the document writes them; an
 * unmatched backtick stays as text. O(n) in the text's length.
 */
export function InlineCode({ text }: { text: string }) {
  const parts = text.split('`');
  // An even count of parts means one backtick was never closed: the last two parts stay text.
  const closed = parts.length % 2 === 1 ? parts.length : parts.length - 1;
  return (
    <>
      {parts.map((part, index) => {
        if (index >= closed) return <Fragment key={index}>{`\`${part}`}</Fragment>;
        return index % 2 === 1 ? (
          <code key={index} className={styles.code}>{part}</code>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        );
      })}
    </>
  );
}
