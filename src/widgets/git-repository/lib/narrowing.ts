import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

/** What the person narrowed the changed files to. It changes no tick. */
export interface Narrowing {
  text: string;
  documentsOnly: boolean;
}

export const NOT_NARROWED: Narrowing = { text: "", documentsOnly: false };

const folded = (text: string) => text.normalize("NFC").toLowerCase();

export const isNarrowed = ({ text, documentsOnly }: Narrowing) => documentsOnly || text.trim() !== "";

/** The rows whose path or name holds every word. */
export function narrow<Row extends Pick<GitChangedRow, "path" | "document">>(rows: readonly Row[], narrowing: Narrowing, nameOf: (row: Row) => string | null): readonly Row[] {
  if (!isNarrowed(narrowing)) return rows;
  const words = folded(narrowing.text).split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (narrowing.documentsOnly && !row.document) return false;
    const said = folded(`${row.path}\n${nameOf(row) ?? ""}`);
    return words.every((word) => said.includes(word));
  });
}
