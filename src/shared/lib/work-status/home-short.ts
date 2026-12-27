/** A macOS or Linux home folder at the start of a path. */
const HOME = /^\/(?:Users|home)\/[^/]+(?=\/|$)/;

/** `/Users/me/dev/atlas` → `~/dev/atlas`: the home folder said as a shell says it. */
export const homeShort = (path: string): string => path.replace(HOME, '~');
