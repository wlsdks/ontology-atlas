/**
 * Groups per-page wiki verdicts into the per-kind report the Library shows
 * (`docs/DECISIONS.md`, "The Library keeps its spine, and computes the
 * structural check itself"). `validate_wiki` answers with the same grouping;
 * `tests/fixtures/wiki-report-folder.mjs` pins both. This module is pure.
 * Advisory is a field on the group, never a caller's filter: advisory
 * findings are reported, counted and ordered last, and `blockingPageCount` is
 * the blocking-only number. Every list is sorted (groups by advisory then code,
 * rows by page, line, code) so two screens enumerate one folder identically.
 */

interface WikiReportProblem {
  code: string;
  message?: string;
  line?: number;
  detail?: { key: string; values?: Record<string, string> };
}

interface WikiReportPageInput {
  page?: string;
  path?: string;
  problems?: readonly WikiReportProblem[];
}

export interface WikiReportRow {
  /** Vault-relative page path, `wiki/<slug>.md`, as `validate_wiki` returns it. */
  page: string;
  /** The full code, instance part included (`missing-field:title`). */
  code: string;
  message: string;
  line?: number;
  detail?: { key: string; values?: Record<string, string> };
}

interface WikiReportGroup {
  /** The finding kind: the code without its instance part. */
  code: string;
  advisory: boolean;
  folder: boolean;
  count: number;
  /** Distinct pages this kind touches, in row order. */
  pages: string[];
  rows: WikiReportRow[];
}

export interface WikiReport {
  pageCount: number;
  fitPageCount: number;
  /** Pages carrying at least one non-advisory finding. */
  blockingPageCount: number;
  findingCount: number;
  /** Pages present in the folder whose bytes have not been judged yet. */
  unmeasured: string[];
  groups: WikiReportGroup[];
}

/** Reported and counted, never "this page is malformed". */
export const WIKI_ADVISORY_CODES: readonly string[] = Object.freeze(['orphan-page', 'shared-source-unlinked']);

/** Findings about the folder's shape rather than one page's text (judged in `src-tauri/crates/wiki-pages/src/folder_judgement.rs`). */
const WIKI_FOLDER_CODES: readonly string[] = Object.freeze([
  'dangling-wikilink',
  'orphan-page',
  'shared-source-unlinked',
]);

const FOLDER = new Set(WIKI_FOLDER_CODES);
const ADVISORY = new Set(WIKI_ADVISORY_CODES);

export function isWikiFolderCode(code: string): boolean {
  return FOLDER.has(wikiFindingCode(code));
}

/** Whether a code is advisory: reported and counted, but never "this page is malformed". */
export function isWikiAdvisoryCode(code: string): boolean {
  return ADVISORY.has(wikiFindingCode(code));
}

/**
 * The finding kind: the code without its instance part.
 * Only `missing-field:<key>` has one, so a reader gets one "required field missing"
 * heading; the row keeps the full code, which agents branch on.
 */
export function wikiFindingCode(code: string): string {
  const text = String(code ?? '');
  const at = text.indexOf(':');
  return at < 0 ? text : text.slice(0, at);
}

function comparePages(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Groups per-page verdicts into the report a person reads. `pages` were judged
 * (vault-relative, the `validate_wiki` page shape); pages in `unmeasured` exist
 * but were not judged yet (the app reads lazily), and must never be drawn as
 * "nothing found".
 */
export function aggregateWikiFindings({
  pages = [],
  unmeasured = [],
}: {
  pages?: readonly WikiReportPageInput[];
  unmeasured?: readonly string[];
} = {}): WikiReport {
  const byCode = new Map<string, WikiReportRow[]>();
  let findingCount = 0;
  let fitPageCount = 0;
  let blockingPageCount = 0;

  for (const entry of pages) {
    const page = String(entry?.page ?? entry?.path ?? '');
    const problems = entry?.problems ?? [];
    if (problems.length === 0) fitPageCount += 1;
    const onlyAdvisory = problems.every((problem) => isWikiAdvisoryCode(problem.code));
    if (!onlyAdvisory) blockingPageCount += 1;
    for (const problem of problems) {
      const kind = wikiFindingCode(problem.code);
      let rows = byCode.get(kind);
      if (!rows) {
        rows = [];
        byCode.set(kind, rows);
      }
      const row: WikiReportRow = {
        page,
        code: String(problem.code ?? ''),
        message: String(problem.message ?? ''),
      };
      if (problem.line !== undefined) row.line = problem.line;
      if (problem.detail !== undefined) row.detail = problem.detail;
      rows.push(row);
      findingCount += 1;
    }
  }

  const groups = [...byCode]
    .map(([code, rows]) => {
      rows.sort(
        (left, right) =>
          comparePages(left.page, right.page) ||
          (left.line ?? 0) - (right.line ?? 0) ||
          comparePages(left.code, right.code),
      );
      return {
        code,
        advisory: isWikiAdvisoryCode(code),
        folder: isWikiFolderCode(code),
        count: rows.length,
        pages: [...new Set(rows.map((row) => row.page))],
        rows,
      };
    })
    // Blocking kinds first (fixable by editing that page), then advisory, each
    // alphabetical by code.
    .sort(
      (left, right) =>
        Number(left.advisory) - Number(right.advisory) || comparePages(left.code, right.code),
    );

  return {
    pageCount: pages.length + unmeasured.length,
    fitPageCount,
    blockingPageCount,
    findingCount,
    unmeasured: [...unmeasured].sort(comparePages),
    groups,
  };
}
