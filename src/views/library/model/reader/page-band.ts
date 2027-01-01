import type { useTranslations } from "use-intl";

import { describeWikiProblem, isWikiFolderCode, type WikiTemplateProblem } from "@/features/library";
import { fileNameJosa, josa } from "@/shared/lib/locale-text/ko-josa";

type Translate = ReturnType<typeof useTranslations<"library">>;

/** One thing to mend on the open page, in the reader's words, and where its press leads. */
export type PageBandRow =
  | { kind: "source"; sentence: string; path: string }
  | { kind: "problem"; sentence: string; problem: WikiTemplateProblem };

export interface PageBandContent {
  rows: readonly PageBandRow[];
  /** Things to mend beyond the rows, which Check results list. */
  more: number;
}

/** The rows the band says; the rest are counted, so the band never takes the text's place. */
const ROWS_SHOWN = 3;

/** The place a citation names, from its `#` on: what a reader has to change in the mark. */
const placeOf = (citation: string) => citation.slice(citation.lastIndexOf("#")).replace(/\]+$/, "");

function problemSentence(problem: WikiTemplateProblem, t: Translate): string {
  const { line, detail } = problem;
  const values = detail?.values ?? {};
  if (line !== undefined) {
    if (detail?.key === "uncited-fact") return t("wikiReader.band.uncited", { line });
    if (detail?.key === "dangling-wikilink") return t("wikiReader.band.missingPage", { line, name: (values.target ?? "").split("/").pop() ?? "" });
    if (detail?.key === "bad-citation") return t("wikiReader.band.unreadMark", { line });
    if (detail?.key === "bad-citation-broken") return t("wikiReader.band.broken", { line });
    if (detail?.key === "bad-citation-capitals") {
      const wrong = placeOf(values.text ?? "");
      return t("wikiReader.band.capitals", { line, wrong, right: placeOf(values.right ?? ""), wrongJosa: josa(wrong, "subject") });
    }
  }
  return describeWikiProblem(problem, t).sentence.replace(/[.。]$/u, "");
}

/** What the editor keeps in view while the person mends `problem`: what is wrong, then what to do. */
export function problemNote(problem: WikiTemplateProblem, t: Translate): string {
  const sentence = problemSentence(problem, t);
  const { action } = describeWikiProblem(problem, t);
  return action === null ? sentence : t("wikiReader.band.note", { sentence, action });
}

/** A finding about the properties at the top of the file, which names no line: what is wrong is missing, or is a whole property. */
export const isAboutProperties = ({ code }: WikiTemplateProblem) => code.startsWith("missing-field") || code === "kind-present" || code === "bad-describes";

/** A finding of how this page sits among the others has nothing in its text to mend, unless it names a line. */
const isMendedHere = (problem: WikiTemplateProblem) => problem.line !== undefined || !isWikiFolderCode(problem.code);

/**
 * What the open page's band says: the sources that changed since it was written, then what its text
 * needs, line by line, then what it lacks as a whole; `null` when nothing waits.
 */
export function pageBandContent({ changedSources, problems, t }: {
  changedSources: readonly { path: string; name: string }[];
  problems: readonly WikiTemplateProblem[];
  t: Translate;
}): PageBandContent | null {
  const mended = problems.filter(isMendedHere).sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity) || 0);
  const rows: PageBandRow[] = [
    ...changedSources.map(({ path, name }) => ({
      kind: "source" as const,
      path,
      sentence: t("wikiReader.band.changed", { file: name, fileJosa: fileNameJosa(name, "subject") }),
    })),
    ...mended.map((problem) => ({ kind: "problem" as const, problem, sentence: problemSentence(problem, t) })),
  ];
  return rows.length === 0 ? null : { rows: rows.slice(0, ROWS_SHOWN), more: Math.max(0, rows.length - ROWS_SHOWN) };
}
