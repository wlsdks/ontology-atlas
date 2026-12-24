import type { GitConflict, GitConflictPlace, GitStopped } from "@/shared/lib/git/repository/merge";

/** Its text and sizes are held back: only the names of its sides are said. */
export const isWithheld = ({ sides }: GitConflict): boolean => sides.ours === null && sides.theirs === null;

export const isDeletedOnce = ({ shape }: GitConflict): boolean => shape === "deletedHere" || shape === "deletedThere";

/** A side is chosen whole: Git wrote no marks into it, or Atlas does not show them. */
export const takesASide = (file: GitConflict): boolean => file.shape === "pickSide" || (file.shape === "marks" && isWithheld(file));

/** Text a person settled by hand: it is read as what they made of it. */
export const isEditedText = (file: GitConflict): boolean => file.settled === "edited" && !takesASide(file);

/** Text a person still has to read. */
export const showsText = (file: GitConflict): boolean => !takesASide(file) && !isWithheld(file) && !isEditedText(file);

/** Only an editor settles it: its marks have to go. */
export const waitsForAnEditor = (file: GitConflict): boolean => file.settled === null && file.shape === "marks" && !isWithheld(file);

export type ConflictWord = "ready" | "usesOurs" | "usesTheirs" | "fileKept" | "fileDeleted" | "places" | "pickSide" | "deletedHere" | "deletedThere";

const SETTLED = { edited: "ready", ours: "usesOurs", theirs: "usesTheirs", kept: "fileKept", deleted: "fileDeleted" } as const;

/** What was chosen for a file, or what is left to do; `null` where its marks do not pair up, which its text tells. */
export function conflictWord(file: GitConflict): ConflictWord | null {
  if (file.settled) return SETTLED[file.settled];
  if (file.shape === "deletedHere" || file.shape === "deletedThere") return file.shape;
  if (takesASide(file)) return "pickSide";
  return file.places > 0 ? "places" : null;
}

export const openConflicts = (stopped: GitStopped): GitConflict[] => stopped.files.filter((file) => file.settled === null);

/** Lines of the file lie between two places that neither shows. */
export function hasGap(before: GitConflictPlace, after: GitConflictPlace): boolean {
  return before.afterLine + before.after.length < after.line - after.before.length;
}

/** A bisect, or a stop to edit a commit, leaves files that no merge made: they are listed as what they are. */
export const hasOwnGroup = (stopped: GitStopped): boolean => stopped.operation === "merge" || stopped.files.length > 0;
