/**
 * An open form or pick held for the folder it was opened in: itself while that folder is the open
 * one, else nothing, so a form never writes into a folder opened after it.
 */
export function ofOpenFolder<Held extends { rootPath: string | null }>(held: Held | null, rootPath: string | null): Held | null {
  return held && held.rootPath === rootPath ? held : null;
}
