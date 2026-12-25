/**
 * Marks that turn the text around them or show nothing, so a name could read as another one. The joiners
 * U+200C and U+200D stay: whole scripts and emoji are written with them.
 */
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E0FFF}]/gu;
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/**
 * A folder's name as a list shows it: each such mark is a box, a Korean name is whole syllables, and one
 * read from the right turns nothing that stands beside it.
 */
export function shownName(name: string): string {
  const shown = name.normalize('NFC').replace(HIDDEN, '▯');
  return RIGHT_TO_LEFT.test(shown) ? `\u2068${shown}\u2069` : shown;
}

/** A path on one line: its first folder and its last two, which tell it apart, and each name as `shownName`. */
export function shownPath(path: string): string {
  const names = path.split('/');
  // An absolute path begins with an empty name.
  const lead = names[0] === '' ? 2 : 1;
  const shown = names.length > lead + 3 ? [...names.slice(0, lead), '…', ...names.slice(-2)] : names;
  return shown.map((name) => shownName(name)).join('/');
}
