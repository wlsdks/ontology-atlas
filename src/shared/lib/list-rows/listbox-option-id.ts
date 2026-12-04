/**
 * A DOM id for a row key that no other key shares: letters, digits and `-` stay, and every other
 * character becomes `_<hex code point>_`, so `a/b`, `a-b` and two Korean slugs never meet. `list`
 * names the listbox, so two lists on one page never share an id.
 */
export function listboxOptionId(list: string, key: string): string {
  let id = `${list}-`;
  for (const character of key) {
    id += /[a-zA-Z0-9-]/.test(character) ? character : `_${character.codePointAt(0)!.toString(16)}_`;
  }
  return id;
}
