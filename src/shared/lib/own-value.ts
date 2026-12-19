/**
 * What a table holds for a word that came from outside, or undefined. A plain `table[word]` also
 * answers for the names every object inherits (`constructor`, `toString`), with something that is
 * no value of the table.
 */
export function ownValue<Value>(table: Readonly<Record<string, Value>>, word: string): Value | undefined {
  return Object.hasOwn(table, word) ? table[word] : undefined;
}
