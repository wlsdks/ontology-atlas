/** The words of each choice for a file in conflict: its press, and the title that asks before an edit goes for good. */
export const CHOICE = {
  ours: { press: "merge.keepOurs", asks: "merge.asksOurs" },
  theirs: { press: "merge.takeTheirs", asks: "merge.asksTheirs" },
  keep: { press: "merge.keepFile", asks: "merge.asksKeep" },
  delete: { press: "merge.deleteFile", asks: "merge.asksDelete" },
} as const;
