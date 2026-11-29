/** Reads one query value: the value a screen takes, or `undefined` when the address names nothing it knows. */
export type SearchField<Value extends string> = (text: string) => Value | undefined;

/** Any text. */
export const anyText: SearchField<string> = (text) => text;

/** One of a closed list of values; anything else reads as absent. */
export function oneOf<const Values extends readonly string[]>(values: Values): SearchField<Values[number]> {
  return (text) => (values as readonly string[]).includes(text) ? text : undefined;
}

/** One of a closed list of values, or a retired value that still names one of them. */
export function oneOfOrRetired<const Values extends readonly string[]>(
  values: Values,
  retired: Readonly<Record<string, Values[number]>>,
): SearchField<Values[number]> {
  const current = oneOf(values);
  return (text) => current(text) ?? (Object.hasOwn(retired, text) ? retired[text] : undefined);
}

type SearchFields = Record<string, SearchField<string>>;

/** A screen's typed query: each key it reads, parsed, or absent. */
export type ScreenSearch<Fields extends SearchFields> = { [Key in keyof Fields]?: ReturnType<Fields[Key]> };

/**
 * A route's `validateSearch`: each key the screen reads becomes its typed value or `undefined`, taking the
 * first of a key written twice. The router keeps every other key beside these untouched, so a key another
 * screen or script owns survives a write. Every known key is answered, an absent one with `undefined`,
 * because the router lays this result over the raw query and a key left out would keep its raw text.
 */
export function screenSearch<Fields extends SearchFields>(fields: Fields) {
  return (search: Record<string, unknown>): ScreenSearch<Fields> => {
    const parsed: Record<string, string | undefined> = {};
    for (const [key, field] of Object.entries(fields)) {
      const raw = Object.hasOwn(search, key) ? search[key] : undefined;
      const text = Array.isArray(raw) ? raw[0] : raw;
      parsed[key] = typeof text === 'string' ? field(text) : undefined;
    }
    return parsed as ScreenSearch<Fields>;
  };
}
