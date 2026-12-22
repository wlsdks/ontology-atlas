/**
 * The document the person chose on the map, per folder. `focusPanel`: chosen by keyboard (the
 * documents' button list or a Connected row), so the panel's title takes the focus.
 */
export interface MapSelection {
  rootPath: string | null;
  slug: string;
  focusPanel?: boolean;
}

/**
 * The selection the map shows: this folder's, and only while its document is still drawn, so a
 * re-read that removed or renamed it leaves nothing selected rather than a selection of nothing.
 */
export function shownSelection(
  selected: MapSelection | null,
  rootPath: string | null,
  drawn: ReadonlyMap<string, unknown>,
): MapSelection | null {
  return selected && selected.rootPath === rootPath && drawn.has(selected.slug) ? selected : null;
}

/**
 * An open form or pick held for the folder it was opened in: itself while that folder is the open
 * one, else nothing, so a form never writes into a folder opened after it.
 */
export function ofOpenFolder<Held extends { rootPath: string | null }>(held: Held | null, rootPath: string | null): Held | null {
  return held && held.rootPath === rootPath ? held : null;
}
