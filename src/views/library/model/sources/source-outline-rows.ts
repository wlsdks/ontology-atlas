import type { useTranslations } from "use-intl";

import { textStart } from "@/shared/lib/library/drawn-part";
import type { SourceOutline } from "@/shared/lib/library/source-text-client";
import type { SourceOutlineState } from "../../lib/sources/use-source-outline";

export interface OutlineRow {
  text: string;
  anchor?: string;
}

/** A `source.outline.*` message key. */
export type OutlineSentence = "unreadable" | "empty" | "noHeadings" | "stopped";

/**
 * Outline rows keep the reader's addresses: Markdown headings use line anchors, DOCX headings `h:`.
 * A format the reader cannot describe says so rather than inventing counts. The count rides on the
 * section label, so the list holds pressable addresses only.
 */
export function outlineRows(
  outline: SourceOutline,
  t: ReturnType<typeof useTranslations<"library">>,
): { rows: OutlineRow[]; count: string | null } {
  const rows: OutlineRow[] = [];
  for (const sheet of outline.sheets) {
    rows.push({ text: t("source.outline.sheet", { sheet: sheet.sheet, rows: sheet.rows }) });
  }
  for (const heading of outline.headings) {
    rows.push({ text: textStart(heading.title), anchor: heading.anchor });
  }
  const paragraphs = outline.unitCount - outline.headings.length;
  const count =
    outline.format === "docx" && paragraphs > 0
      ? t("source.outline.paragraphs", { count: paragraphs })
      : outline.format === "csv"
        ? t("source.outline.records", { count: outline.unitCount })
        : null;
  return { rows, count };
}

/**
 * The rows once, so the section's marker, its sentence and its list cannot disagree. A file read only
 * partway always has the sentence that says so, above whatever was listed. Otherwise, with nothing to
 * list, `sentence` says why: this reader has no text for the format (PDF), the file holds no text, or
 * it has text and no heading. A CSV's count is its whole shape, so it needs no sentence.
 */
export function outlineSummary(
  outline: SourceOutlineState,
  t: ReturnType<typeof useTranslations<"library">>,
): { rows: OutlineRow[]; count: string | null; sentence: OutlineSentence | null } {
  if (outline.phase !== "ready" || !outline.outline) return { rows: [], count: null, sentence: null };
  const { rows, count } = outlineRows(outline.outline, t);
  const { format, unitCount, stopped } = outline.outline;
  if (stopped) return { rows, count, sentence: "stopped" };
  if (rows.length > 0) return { rows, count, sentence: null };
  if (format === "pdf" || format === "binary") return { rows, count, sentence: "unreadable" };
  if (unitCount === 0) return { rows, count: null, sentence: "empty" };
  return { rows, count, sentence: format === "csv" ? null : "noHeadings" };
}
