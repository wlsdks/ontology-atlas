/**
 * Per folder, the `statementKey`s of rows a settle turn was sent and returned unchanged. Held for
 * the app session, so leaving Unknowns and coming back still takes the next rows; never written.
 */
const setAsideByFolder = new Map<string, ReadonlySet<string>>();

const NONE: ReadonlySet<string> = new Set();

export function rowsSetAside(rootPath: string | null): ReadonlySet<string> {
  return (rootPath ? setAsideByFolder.get(rootPath) : null) ?? NONE;
}

/** A new set each time, so a memo keyed on the folder's set sees the change. */
export function setRowsAside(rootPath: string, keys: Iterable<string>): void {
  setAsideByFolder.set(rootPath, new Set([...rowsSetAside(rootPath), ...keys]));
}
