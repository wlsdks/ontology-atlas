import type { CitedPlace } from "@/shared/lib/open-vault/library-protocol";
import type { SourceUnit } from "@/shared/lib/library/source-text-client";

/** One line of a source as it is read: its address in the margin and its words. */
export interface SourceLine {
  /** What a citation writes after `#`, or null for a blank line, which nothing can cite. */
  anchor: string | null;
  /** The number the margin shows, or empty where the format numbers nothing (a paragraph of a DOCX). */
  address: string;
  text: string;
  /** The worksheet, on the first row drawn from it. */
  sheet?: string;
}

/** A run of blank lines longer than this is one gap in the numbers, so a file of newlines costs nothing. */
const BLANKS_DRAWN = 20;

const numberOf = (anchor: string) => /^(?:l|r|s\d+r)(\d+)$/.exec(anchor)?.[1] ?? "";

/** The file's units as lines, with the blank lines the reader left out put back. O(units). */
export function sourceLines(units: readonly SourceUnit[]): SourceLine[] {
  const lines: SourceLine[] = [];
  let sheet: string | undefined;
  let last = 0;
  for (const unit of units) {
    const address = numberOf(unit.anchor);
    if (unit.kind === "line" && address !== "") {
      const number = Number(address);
      if (number - last - 1 <= BLANKS_DRAWN) {
        for (let blank = last + 1; blank < number; blank += 1) lines.push({ anchor: null, address: String(blank), text: "" });
      }
      last = number;
    }
    lines.push({ anchor: unit.anchor, address, text: unit.text, ...(unit.sheet !== undefined && unit.sheet !== sheet ? { sheet: unit.sheet } : {}) });
    sheet = unit.sheet;
  }
  return lines;
}

/** How many lines the file has: the last line's own number where lines are numbered. */
export function lineCount(lines: readonly SourceLine[]): number {
  const last = lines.at(-1);
  return last?.anchor?.startsWith("l") ? Number(last.address) : lines.length;
}

/** The pages that cite each address, for the line that carries it. */
export function citingPages(places: readonly CitedPlace[]): ReadonlyMap<string, CitedPlace["pages"]> {
  return new Map(places.map((place) => [place.anchor, place.pages]));
}
