import type { StubPathChange } from "./desktop-rail-arrival-harness";

/**
 * Whether code a fixture's note cites is gone, or is a file changed after the note: what the map
 * draws as changed, worked out from the made-up dates alone. A folder's date says nothing.
 */
export function codeMovedAfter(documentChangedAt: string | null, cited: readonly StubPathChange[]): boolean {
  return cited.some(({ exists, isDir, lastChangedAt }) => {
    if (!exists) return true;
    return !isDir && documentChangedAt !== null && lastChangedAt !== null && Date.parse(lastChangedAt) > Date.parse(documentChangedAt);
  });
}
