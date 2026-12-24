/**
 * A text with each path of this computer given by the name it ends in, for a line kept in the
 * folder: a path usually holds the account name. A request Atlas writes itself names the code folder
 * by its path, so this is not only about what a person types.
 *
 * `folder` is the open folder. Its path and its account are known exactly, so they are found with
 * spaces and after any character. Any other path is known by where it starts, which leaves a web
 * route (`/api/users/42`) and a slash command alone. What it cannot see is listed in
 * `docs/features/map/agent-work-visibility.md`.
 */
export function textWithoutPaths(text: string, folder: string | null = null): string {
  const parts = folder && ABSOLUTE.test(folder) ? partsOf(folder) : [];
  const account = parts.findIndex((part) => HOMES.test(part)) + 1;
  const homeEnd = account > 0 && account < parts.length ? account + 1 : 0;
  // A web address is another computer's: only what stands between two of them is read.
  return text.split(WEB_ADDRESS).map((piece, index) => {
    if (index % 2 === 1) return piece;
    let line = piece;
    if (parts.length > 1 && parts.length !== homeEnd) line = line.replace(spellingsOf(parts), () => parts.at(-1)!);
    if (homeEnd) line = line.replace(spellingsOf(parts.slice(0, homeEnd), String.raw`(?![\p{L}\p{N}_-])`), HOME);
    return line
      .replace(ANY_HOME, (whole: string, offset: number) => (whole.includes('home') && RELATIVE.test(line.slice(Math.max(0, offset - RELATIVE_REACH), offset)) ? whole : HOME))
      .replace(QUOTED, (_whole, quote: string, path: string) => quote + nameOf(path))
      .replace(BARE, (_whole, before: string, path: string) => before + nameOf(path))
      .replaceAll(HOME, '~');
  }).join('');
}

/** Stands for a home folder until the path around it is read; a private-use character no text holds. */
const HOME = '\uE000';
const SEPARATOR = String.raw`(?:[\\/]|%2[Ff]|%5[Cc])`;
const DRIVE = String.raw`(?<![A-Za-z])[A-Za-z](?::|%3[Aa])`;
/** A file's address, or the one an editor opens it by. */
const ADDRESS = String.raw`(?:[Ff][Ii][Ll][Ee]:\/\/(?:localhost)?|vscode(?:-insiders)?:\/\/file)`;
/** What stands between two parts; bounded, so a ruled line of slashes costs no more than a word. */
const BETWEEN = `${SEPARATOR}{1,4}`;
const HOMES = /^(?:users|home)$/i;
const ABSOLUTE = /^(?:[\\/]|[A-Za-z]:[\\/])/;

const WEB_ADDRESS = /(https?:\/\/[^\s"'`<>]+)/i;

/** One character of an account name; the next one never starts a separator. */
const NAME = String.raw`(?:\\ |(?!${SEPARATOR})[^\s"'\x60()\[\]<>,;:!?|*\uE000」』”’])`;
/**
 * `/Users/<name>` and `/home/<name>` as macOS and Linux spell them, so `/users/login` stays, and a
 * drive's `Users` in any case. A name may hold two spaces when a separator or a closing quote follows it.
 */
const ANY_HOME = new RegExp(
  String.raw`${ADDRESS}?(?:(?:${SEPARATOR}{0,2}${DRIVE})?${BETWEEN}(?:Users|home)|${SEPARATOR}{0,2}${DRIVE}${BETWEEN}[Uu][Ss][Ee][Rr][Ss])${BETWEEN}`
  + String.raw`${NAME}+(?:(?: [\p{L}\p{N}_.-]+){1,2}(?=${SEPARATOR}|["'\x60」』”’]))?`,
  'gu',
);
/** Before `/home/`, the start of a path below the folder, as in `src/home/index.ts`. */
const RELATIVE = /(?:^|[\s"'`()[\]<>,=:])[A-Za-z0-9_.@][\w.@-]*(?:[\\/][\w.@-]+)*$/;
/** How far before a home folder `RELATIVE` looks: reading all of a long paste at each one took seconds. */
const RELATIVE_REACH = 200;

/** Where a computer's own folders start, so that `/foo/bar` and `/api/users` do not. */
const TOP = 'Users|Volumes|Applications|Library|System|private|home|root|mnt|media|run|opt|srv|var|tmp|usr|etc';
const START = String.raw`${ADDRESS}?(?:${HOME}${SEPARATOR}|\/(?:${TOP})\/|\/?${DRIVE}${SEPARATOR}|(?:\\\\|(?<!:)\/\/)[^\s\\/]+[\\/])`;
const QUOTED = new RegExp(String.raw`(["'\x60])(${START}(?:(?!\1)[^\n])*)`, 'g');
/** Any character may stand before a path but one that continues a word, a relative path or `~`. */
const BARE = new RegExp(String.raw`(^|[^\p{L}\p{N}_.~\\/\uE000-])(${START}(?:\\ |[^\s"'\x60()\[\]<>,」』”’])*)`, 'gu');

function partsOf(path: string): string[] {
  return path.replace(new RegExp(`^${ADDRESS}`), '')
    .replace(new RegExp(String.raw`^\/?${DRIVE}`), '')
    .split(new RegExp(SEPARATOR)).filter(Boolean);
}

function nameOf(path: string): string {
  return partsOf(path).at(-1) ?? path;
}

/** Every way `parts` is written as an absolute path: either slash, doubled, escaped, encoded, composed or not. */
function spellingsOf(parts: readonly string[], end = ''): RegExp {
  const spelled = parts.map((part) => {
    const forms = [part.normalize('NFC'), part.normalize('NFD')].flatMap((form) => [
      form.replace(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`).replaceAll(' ', String.raw`(?: |\\ )`),
      encodeURIComponent(form).replace(/[.*()]/g, String.raw`\$&`),
    ]);
    return `(?:${[...new Set(forms)].join('|')})`;
  });
  return new RegExp(`${ADDRESS}?(?:${SEPARATOR}{0,2}${DRIVE})?${BETWEEN}${spelled.join(BETWEEN)}${end}`, 'giu');
}
