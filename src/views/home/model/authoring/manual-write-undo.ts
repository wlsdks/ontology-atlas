/**
 * One manual write, as the bytes of its file before and after; `null` is "no file". Undo puts the
 * before bytes back only while the file still holds the after bytes.
 */
export interface ManualWrite {
  id: number;
  /** The folder the write was made in; Undo never writes into another one. */
  folder: string | null;
  slug: string;
  before: string | null;
  after: string | null;
}

export type UndoStep =
  | { action: "delete"; written: string }
  | { action: "create"; content: string }
  | { action: "save"; content: string; written: string };

/** A delete and a save name the text the undone write left: the file must still hold it when they land. */
export function planUndo(write: ManualWrite, currentText: string | null): UndoStep | "changed" {
  if (currentText !== write.after) return "changed";
  if (write.after === null) return write.before === null ? "changed" : { action: "create", content: write.before };
  if (write.before === null) return { action: "delete", written: write.after };
  return { action: "save", content: write.before, written: write.after };
}
