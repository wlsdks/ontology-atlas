import { WIKI_DIR } from "@/shared/lib/library/wiki-page-schema";

/** The pages one log line names, as wiki slugs. */
export interface LoggedPages {
  created: string[];
  revised: string[];
}

/**
 * The pages of a `sources → pages` line: one mark may close a run of names (`a, b (new)`), as a
 * wiki run writes it, or follow each (`a (revised), b (revised)`), as an automation does. Null for a
 * line that names no page.
 */
export function pagesOfLogSummary(summary: string): LoggedPages | null {
  const arrow = summary.lastIndexOf("→");
  if (arrow < 0) return null;
  const pages: LoggedPages = { created: [], revised: [] };
  let unmarked: string[] = [];
  for (const name of summary.slice(arrow + 1).trim().split(", ")) {
    const marked = /^(.*) \((new|revised)\)$/.exec(name);
    unmarked.push(`${WIKI_DIR}/${marked ? marked[1] : name}`);
    if (!marked) continue;
    pages[marked[2] === "new" ? "created" : "revised"].push(...unmarked);
    unmarked = [];
  }
  return pages.created.length + pages.revised.length > 0 ? pages : null;
}
