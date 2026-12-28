/** How many open lines a folder needs before they lead its Wiki: fewer do not say which file to bring. */
const ENOUGH_OPEN_LINES = 3;

export type EmptyFolderView = "found" | "few" | "none";

/**
 * What the Wiki of a folder without a source and a page leads with: the documents the folder already
 * holds, else what its concepts say they do not know, else the drawing. `null` while an answer that
 * decides it is not in yet, so nothing is drawn that the answer would take away.
 */
export function emptyFolderView({ found, openLines }: { found: number | null; openLines: number | null }): EmptyFolderView | null {
  if (found === null) return null;
  if (found > 0) return "found";
  if (openLines === null) return null;
  return openLines >= ENOUGH_OPEN_LINES ? "few" : "none";
}
