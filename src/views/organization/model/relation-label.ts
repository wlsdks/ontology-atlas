/** A fact's `says` in every answer: `fact:` and the name shown, the one written first in its document. */
const FACT_PREFIX = 'fact:';

/** The catalogue's key for the word of the kind, and a bare `says` the report gives a withheld fact name. */
const FACT = 'fact';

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

/** The current locale's `relations` messages: each relation's word by its raw word, and `fact`, the word for the kind. */
export type RelationWords = Readonly<Record<string, string>>;

const comparable = (text: string) => text.trim().toLowerCase();

/** Whether `name` reads as one of the relations: its label in this locale, or its raw word with `_` or a space. */
function looksLikeARelation(name: string, words: RelationWords): boolean {
  const wanted = comparable(name);
  return Object.entries(words).some(([raw, label]) =>
    raw !== FACT && [label, raw, raw.replaceAll('_', ' ')].some((form) => comparable(form) === wanted));
}

/**
 * The words a relation reads as on screen and in a copy. A fact reads as its name, and its `fact:`
 * is never shown; a name that reads as a relation's word or label is marked as a fact
 * (`Fact · Who decides`). A relation reads as its message, or as written when it has none; a bare
 * `fact`, which the report gives when it withholds a name, reads as the word for the kind.
 */
export function relationLabel(says: string, words: RelationWords): string {
  const name = factName(says);
  if (name === null) return words[says] ?? says;
  return looksLikeARelation(name, words) ? `${words[FACT] ?? FACT} · ${name}` : name;
}
