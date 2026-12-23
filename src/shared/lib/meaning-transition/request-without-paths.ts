/**
 * A request with each absolute path given as the name it ends in, for a line kept in the folder:
 * a path usually holds the account name. A request Atlas writes itself names the code folder by its
 * path, so this is not only about what a person types.
 *
 * A path is known by its start (`/`, `C:\`, `\\server`, `file://`) and by more than one part, so a
 * web address and a one-word `/command` stay. A path with a space in it is read whole between
 * quotes or backticks, and when it is one of `known`.
 */
export function requestWithoutPaths(text: string, known: readonly (string | null)[] = []): string {
  const spelled = known.filter((path): path is string => Boolean(path) && isPath(path!));
  return spelled
    .toSorted((left, right) => right.length - left.length)
    .reduce((line, path) => line.replaceAll(path, () => nameOf(path)), text)
    .replace(QUOTED, (_whole, quote: string, path: string) => quote + nameOf(path))
    .replace(BARE, (_whole, before: string, path: string) => before + nameOf(path));
}

const START = String.raw`(?:file:\/\/)?(?:\/(?=[^\s/])|[A-Za-z]:[\\/]|\\\\(?=[^\s\\]))`;
const QUOTED = new RegExp(String.raw`(["'\`])(${START}(?:(?!\1)[^\n])*)`, 'g');
const BARE = new RegExp(String.raw`(^|[\s(\[<=:,「『“‘])(${START}(?:\\ |[^\s"'\`()\[\]<>,」』”’])*)`, 'g');
const HOMES = /^(?:users|home)$/i;

function partsOf(path: string): string[] {
  return path.replace(/^file:\/\//, '').replace(/^[A-Za-z]:/, '').split(/[\\/]+/).filter(Boolean);
}

function isPath(path: string): boolean {
  return new RegExp(`^${START}`).test(path) && partsOf(path).length > 1;
}

/** The last part; `~` for a home folder itself, whose last part is the account name. */
function nameOf(path: string): string {
  if (!isPath(path)) return path;
  const parts = partsOf(path);
  return HOMES.test(parts.at(-2)!) ? '~' : parts.at(-1)!;
}
