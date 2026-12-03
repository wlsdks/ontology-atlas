/**
 * A DOM id for a row key that no other key shares: letters, digits and `-` stay, and every other
 * character becomes `_<hex code point>_`, so `a/b`, `a-b` and two Korean slugs never meet.
 */
export function listboxOptionId(key: string): string {
  let id = 'unknown-';
  for (const character of key) {
    id += /[a-zA-Z0-9-]/.test(character) ? character : `_${character.codePointAt(0)!.toString(16)}_`;
  }
  return id;
}
