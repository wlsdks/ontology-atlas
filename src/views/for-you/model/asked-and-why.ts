/** The question itself, and what its writer said before it; `why` is null when nothing was. */
export interface AskedAndWhy {
  asked: string;
  why: string | null;
}

/** An end mark, its space, then no lower-case letter: `e.g. this` goes on, and `main.rs` has no space. */
const SENTENCE_START = /[.!?](?:\s+)(?!\p{Ll})|[。！？]\s*(?=\S)/gu;

const isInsideCode = (text: string, index: number): boolean => text.slice(0, index).split('`').length % 2 === 0;

/** Parts a question's last sentence from the ones that lead to it. */
export function askedAndWhy(statement: string): AskedAndWhy {
  const starts = [...statement.matchAll(SENTENCE_START)]
    .map((match) => match.index + match[0].length)
    .filter((start) => start < statement.length && !isInsideCode(statement, start));
  const last = starts.at(-1);
  if (last === undefined) return { asked: statement, why: null };
  return { asked: statement.slice(last), why: statement.slice(0, last).trimEnd() };
}
