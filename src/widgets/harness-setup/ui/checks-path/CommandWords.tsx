import { Fragment } from 'react';

/**
 * A command that wraps between its words, never at a hyphen inside one (`--manifest-path`); a word
 * wider than the line still breaks anywhere. The spaces stay text, so a copy reads the command.
 */
export function CommandWords({ text }: { text: string }) {
  return text.split(' ').map((word, index) => (
    <Fragment key={index}>
      {index > 0 ? ' ' : null}
      <span className="inline-block max-w-full indent-0 [overflow-wrap:anywhere]">{word}</span>
    </Fragment>
  ));
}
