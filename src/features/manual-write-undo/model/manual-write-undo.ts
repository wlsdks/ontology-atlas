/** One file of a manual write, as its bytes before and after; `null` is "no file". */
export interface ManualFileWrite {
  slug: string;
  before: string | null;
  after: string | null;
}

/**
 * One manual write, with every file it touched in the order they were written. Undo puts the before
 * bytes back, last file first, and only while each file still holds its after bytes. A concept
 * that had no `uid:` line keeps the one the write gave it.
 */
/** A concept that was chosen; only the map knows its id there, and it finds one by slug too. */
export interface ChosenConcept {
  slug: string;
  nodeId?: string;
}

export interface ManualWrite {
  id: number;
  /** The document it was asked for, whose notice speaks of it. */
  slug: string;
  /** The concept changed, for the notice that says it was undone. */
  name: string;
  /** The folder the write was made in; Undo never writes into another one. */
  folder: string | null;
  files: ManualFileWrite[];
  /** The concept that was chosen when the write took it away. */
  chosen?: ChosenConcept;
}

export type UndoStep =
  | { action: "delete"; written: string }
  | { action: "create"; content: string }
  | { action: "save"; content: string; written: string };

/** A delete and a save name the text the undone write left: the file must still hold it when they land. */
export function planUndo(write: ManualFileWrite, currentText: string | null): UndoStep | "changed" {
  if (currentText !== write.after) return "changed";
  if (write.after === null) return write.before === null ? "changed" : { action: "create", content: write.before };
  if (write.before === null) return { action: "delete", written: write.after };
  return { action: "save", content: write.before, written: write.after };
}
