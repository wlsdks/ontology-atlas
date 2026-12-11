/**
 * A path as a person reads it: Windows' extended-length prefix (`\\?\C:\…`, `\\?\UNC\server\…`),
 * which `fs::canonicalize` adds, removed.
 */
export function plainFolderPath(path: string): string {
  if (path.startsWith('\\\\?\\UNC\\')) return `\\\\${path.slice('\\\\?\\UNC\\'.length)}`;
  return path.startsWith('\\\\?\\') ? path.slice('\\\\?\\'.length) : path;
}

/**
 * Letters, digits and the punctuation a folder path commonly holds, none of which any shell reads
 * inside double quotes (no `$`, backtick, `"`, `%`, `!` or `'`), so one quoted command pastes the
 * same into zsh, bash, fish, PowerShell and cmd. A backslash is a separator only in a Windows path;
 * in a POSIX one bash and fish would read `\\` inside the quotes.
 */
const PASTE_SAFE_POSIX_PATH = /^\/[\p{L}\p{N}\p{M} ._\-+@~/,()[\]]*$/u;
const PASTE_SAFE_WINDOWS_PATH = /^(?:[A-Za-z]:\\|\\\\)[\p{L}\p{N}\p{M} ._\-+@~\\,()[\]]*$/u;

/**
 * The one command that starts Git in `folder`, for the person to run in their own terminal (Atlas
 * never runs it), or null when the path holds a character a shell might read: then the person
 * runs a bare `git init` inside the folder.
 */
export function gitInitCommand(folder: string): string | null {
  const path = plainFolderPath(folder);
  return PASTE_SAFE_POSIX_PATH.test(path) || PASTE_SAFE_WINDOWS_PATH.test(path) ? `git -C "${path}" init` : null;
}
