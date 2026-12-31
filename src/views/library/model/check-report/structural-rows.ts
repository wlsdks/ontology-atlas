import { groupedBy } from "@/shared/lib/grouped-by";
import type { useTranslations } from "use-intl";

import {
  describeWikiProblem,
  type WikiProblemContext,
  type WikiProblemWhere,
  type WikiProblemWords,
} from "@/features/library";
import type { WikiReport, WikiReportRow } from "@/shared/lib/library/wiki-report";

/**
 * Rows in one code group naming the same page and sentence merge into one row whose door carries
 * every place; places come from the describer in the reader's words.
 */
export interface StructuralRow {
  row: WikiReportRow;
  words: WikiProblemWords;
  /** Every place this row stands for, in the validator's order. */
  places: WikiProblemWhere[];
}

/** A page without its frontmatter lacks every required line, which is one thing to repair: one row names them all. */
function withMissingLinesOfAPageTogether(rows: readonly WikiReportRow[]): WikiReportRow[] {
  const fieldsByPage = groupedBy(rows.filter((row) => row.detail?.key === "missing-field"), (row) => row.page);
  return rows.flatMap((row) => {
    if (row.detail?.key !== "missing-field") return [row];
    const ofPage = fieldsByPage.get(row.page)!;
    if (ofPage[0] !== row) return [];
    const field = ofPage.map((one) => one.detail?.values?.field).filter((name) => name !== undefined).join(", ");
    return [{ ...row, detail: { ...row.detail, values: { ...row.detail.values, field } } }];
  });
}

export function collapseStructuralRows(
  rows: readonly WikiReportRow[],
  t: ReturnType<typeof useTranslations<"library">>,
  context: WikiProblemContext,
): StructuralRow[] {
  const out: StructuralRow[] = [];
  const at = new Map<string, number>();
  for (const row of withMissingLinesOfAPageTogether(rows)) {
    const words = describeWikiProblem(row, t, context);
    // A unit separator between the fields, since a page path can hold any character a folder allows.
    const key = `${row.page}␟${words.sentence}`;
    const seen = at.get(key);
    if (seen === undefined) {
      at.set(key, out.length);
      out.push({ row, words, places: words.where ? [words.where] : [] });
    } else if (words.where) {
      out[seen]!.places.push(words.where);
    }
  }
  return out;
}

/** The sentence with each place taken out and each name kept: what makes two rows one finding said twice. */
export function sentenceShape(words: WikiProblemWords): string {
  return words.segments
    .map((segment) =>
      segment.kind === "text"
        ? `t${segment.text}`
        : segment.kind === "where"
          ? "w"
          : `g${segment.target.kind}:${segment.target.id}`,
    )
    .join("␟");
}

/**
 * A sentence is shared only when every row's shape and place read alike; one that names a different
 * page or line on each row is the finding itself. The action is judged apart: one code can carry two
 * repairs, and a wrong one printed once is worse than a right one printed twice.
 */
export function sharedRule(rows: readonly StructuralRow[]): { sentence: StructuralRow | null; action: string | null } {
  const first = rows[0];
  if (!first) return { sentence: null, action: null };
  const shape = sentenceShape(first.words);
  const place = first.words.where?.label ?? null;
  const sameSentence = rows.every(
    (entry) => sentenceShape(entry.words) === shape && (entry.words.where?.label ?? null) === place,
  );
  const action = first.words.action;
  const sameAction = action !== null && rows.every((entry) => entry.words.action === action);
  return { sentence: sameSentence ? first : null, action: sameAction ? action : null };
}

/** Whether the computed half may call the wiki clean: no finding, and no page still unread. */
export function isStructurallyClean(report: Pick<WikiReport, "groups" | "unmeasured">): boolean {
  return report.groups.length === 0 && report.unmeasured.length === 0;
}

/** The lines a door adds: none where the sentence names the line itself, which a door would say twice. */
export function doorPlaces({ words, places }: Pick<StructuralRow, "words" | "places">): string[] {
  const isSaid = words.segments.some((segment) => segment.kind === "where" && segment.where.lineLabel === undefined);
  return isSaid ? [] : places.map((place) => place.lineLabel ?? place.label);
}

/** `wiki/<slug>.md` as the aggregator carries it, to the slug the reader opens. */
export function pageSlug(path: string): string {
  return path.replace(/\.md$/, "");
}
