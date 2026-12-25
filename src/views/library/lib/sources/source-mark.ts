import { isKnownChanged, type LibrarySourceRow } from "@/entities/docs-vault";

/** A source is called changed only when a page recorded what it read. */
export function sourceMarkOf({ state, writeUps = [] }: Pick<LibrarySourceRow, "state" | "writeUps">): "rowNoPage" | "rowCitedOnly" | "rowChanged" | "rowUnsure" | null {
  if (state === "not-compiled") return writeUps.length > 0 ? "rowCitedOnly" : "rowNoPage";
  if (state === "stale") return isKnownChanged({ writeUps }) ? "rowChanged" : "rowUnsure";
  return null;
}
