/** A fact's `says` in every answer: `fact:` and the name shown, the one written first in its document. */
const FACT_PREFIX = 'fact:';

/** The name in a fact's `says`; `null` for one of the shape's relations. */
export function factName(says: string): string | null {
  return says.startsWith(FACT_PREFIX) ? says.slice(FACT_PREFIX.length) : null;
}

/** The names of the facts a document's relations hold, in the order the overview lists them. */
export function factNames(relations: readonly { says: string }[]): string[] {
  return relations.flatMap((relation) => {
    const name = factName(relation.says);
    return name === null ? [] : [name];
  });
}

/** The message catalogue's word for a relation, looked up by `relations.<says>`. */
export interface RelationWords {
  has: (key: `relations.${string}`) => boolean;
  word: (key: `relations.${string}`) => string;
}

/**
 * The words a relation reads as on screen and in a copy: a fact reads as its name, even one that
 * equals a relation's word, and its `fact:` is never shown; a relation reads as its message, or as
 * written when it has none.
 */
export function relationLabel(says: string, words: RelationWords): string {
  const name = factName(says);
  if (name !== null) return name;
  const key = `relations.${says}` as const;
  return words.has(key) ? words.word(key) : says;
}
