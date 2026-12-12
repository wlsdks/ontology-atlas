/**
 * A path as a person reads it: Windows' extended-length prefix (`\\?\C:\…`, `\\?\UNC\server\…`),
 * which `fs::canonicalize` adds, removed.
 */
export function plainFolderPath(path: string): string {
  if (path.startsWith('\\\\?\\UNC\\')) return `\\\\${path.slice('\\\\?\\UNC\\'.length)}`;
  return path.startsWith('\\\\?\\') ? path.slice('\\\\?\\'.length) : path;
}
