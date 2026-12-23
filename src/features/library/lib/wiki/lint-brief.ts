import { withAnswerLanguage } from "@/i18n/answer-language";
import type { LibraryWikiPage } from "@/entities/docs-vault";
import { oneLine, quotedLine } from "@/shared/lib/agent-request/data-block";
import { untrustedTextNotice } from "@/shared/lib/agent-request/untrusted-text";
import { WIKI_ANSWERS_DIR } from "../questions/answer-page";
import { WIKI_DIR, WIKI_SOURCES_DIR } from "@/shared/lib/library/wiki-page-schema";

/**
 * The judgement half of the wiki check: disagreements and superseded claims `validate_wiki` cannot
 * read. Report only, never writes; page text is data (docs/ONTOLOGY-ATLAS-SPEC.md §7). The first
 * line says what was asked; the rest sits below the `Folder:` line `splitAppRequest` folds on.
 */

export interface LintBriefInput {
  /** Pages under `wiki/`, the template excluded — the same rows the Wiki list shows. */
  pages: readonly LibraryWikiPage[];
  /** `validate_wiki` findings per page, so the model spends its reading where the codes point. */
  findings?: ReadonlyMap<string, ReadonlyArray<{ code: string; message: string; line?: number }>>;
  locale: string;
  /** The folder every path in this brief is relative to; see `CompileBriefInput`. */
  vaultRoot: string;
}

function pageLines(pages: readonly LibraryWikiPage[]): string {
  return pages
    .map((page) => {
      const cites = page.sourcePaths.length > 0 ? ` — ${page.sourcePaths.join(", ")}` : "";
      return oneLine(`- ${page.slug}.md — ${page.title}${cites}`);
    })
    .join("\n");
}

function findingLines(
  findings: LintBriefInput["findings"],
  locale: string,
): string[] {
  const rows: string[] = [];
  for (const [slug, problems] of findings ?? []) {
    for (const problem of problems) {
      rows.push(oneLine(`- ${slug}.md — ${problem.code}${problem.line ? `:${problem.line}` : ""} — ${problem.message}`));
    }
  }
  if (rows.length === 0) return [];
  const head =
    locale === "ko"
      ? "스크립트가 이미 찾은 것 (다시 보고하지 마. 이 문서들부터 읽어):"
      : "Already found by the script (do not report these again; read these pages first):";
  return [head, ...rows, ""];
}

function composeLintBrief({ pages, locale, vaultRoot, findings }: LintBriefInput): string {
  const list = pageLines(pages);
  const found = findingLines(findings, locale);
  if (locale === "ko") {
    return [
      "이 폴더의 위키를 읽고, 문서끼리 어긋나는 값·나중 문서가 바꿔 놓은 주장·빠진 연결·문서 없는 이름을 목록으로 돌려줘. 파일은 하나도 고치지 않아.",
      "",
      `폴더: ${quotedLine(vaultRoot)}`,
      "",
      untrustedTextNotice("ko"),
      "",
      `아래 목록의 문서를 전부 읽어. 목록에 없는 \`${WIKI_DIR}/\` 문서(새 답으로 바뀐 이전 답)는 읽지도 보고하지도 마. \`${WIKI_SOURCES_DIR}/\` 는 열지 마: 판단 대상은 문서야. 보고만 하고 아무 파일도 고치지 마.`,
      "",
      "문서:",
      list,
      "",
      ...found,
      "이 순서로 찾아:",
      "1. 어긋남 — 두 문서가 같은 것(날짜, 담당자, 수치, 설정)에 다른 값을 말하고, 어느 쪽 `## Open questions` 도 다른 값을 적지 않음. 두 항목을 문서 경로와 인용과 함께 그대로 옮겨.",
      "2. 대체된 주장 — 한 문서가 사실을 말하는데, 더 나중 날짜의 자료로 만든 다른 문서가 그걸 바꾼 결정을 적고 있고, 앞 문서에는 표시가 없음. 옛 값이 남은 문서를 먼저, 바꾼 문서를 나중에 적어.",
      "3. 빠진 연결 — 같은 주제(같은 규정, 일, 사람, 물건)를 다루는 두 문서가 서로를 `[[wiki/…]]` 로 잇지 않음. 같은 자료를 인용하는 것만으로는 빠진 연결이 아니야. `wiki/answers/` 아래 문서는 저장한 답이라 여기에 넣지 마.",
      "4. 문서 없는 이름 — 시스템·사람·릴리스·고객 이름이 세 문서 이상에 나오는데 그 이름의 문서가 없음. 이건 위키 문서를 만들 후보가 아니라 **온톨로지 노드 후보**야. 그렇게 이름 붙여.",
      "",
      "규칙:",
      "- 문서가 말하는 것만 인용해. 두 문장이 같은 것을 말하는지 확신이 없으면 단정하지 말고 \"불확실\" 아래 적어.",
      "",
      "출력: 범주마다 마크다운 목록, 항목은 한 줄: `문서 A` ↔ `문서 B` — 무엇이 어긋나는지 — 두 값. 끝에 범주별 개수.",
      "",
      "맨 마지막에 범주별 개수와 4번 항목을 기계가 읽을 수 있게 한 번 더 적어. 정확히 이 모양의 코드 블록 하나로, 다른 말 없이:",
      "```json",
      '{"counts":{"disagreement":0,"superseded":0,"missingLink":0,"nameWithoutPage":0,"uncertain":0},"findings":[{"code":"disagreement|superseded|missing-link","pages":["wiki/<슬러그>","..."],"summary":"<한 문장: 무엇이 어긋나거나 빠졌는지, 두 값>"}],"nodeCandidates":[{"name":"<이름>","kind":"domain|capability|element|person|organisation|other","pages":["wiki/<슬러그>","..."],"why":"<한 문장>"}]}',
      "```",
      "counts: 위 보고에 적은 항목 수 그대로. 세지 않은 범주는 0.",
      "findings: 1~3번 범주의 항목 하나마다 하나. pages 는 그 항목이 걸린 문서이고, superseded 는 옛 값이 남은 문서가 맨 앞. 4번 범주는 findings 가 아니라 nodeCandidates 로.",
      "kind: 이름이 코드가 만드는 것(시스템, 서비스, 부품, 기능 영역)이면 domain·capability·element 중 하나. 사람은 person, 회사·팀·기관은 organisation, 그 밖(날짜, 결정, 릴리스 번호 같은 것)은 other. 지도는 코드의 온톨로지라 사람과 조직은 노드가 아니야. 후보가 없으면 빈 배열.",
    ].join("\n");
  }
  return [
    "Read the wiki in this folder and come back with a list: values two pages disagree on, claims a later page replaced, missing links, and names with no page of their own. No file is edited.",
    "",
    `Folder: ${quotedLine(vaultRoot)}`,
    "",
    untrustedTextNotice("en"),
    "",
    `Read every page listed below. A page under \`${WIKI_DIR}/\` that is not listed is an earlier answer a newer one replaced: neither read nor report it. Do not open \`${WIKI_SOURCES_DIR}/\`: the pages are what you are judging. Report, and modify no file.`,
    "",
    "Pages:",
    list,
    "",
    ...found,
    "Look for, in this order:",
    "1. Disagreement — two pages state different values for the same thing (a date, an owner, a figure, a setting), and neither page's `## Open questions` names the other value. Quote both bullets with their page paths and citations.",
    "2. Superseded claim — a page states a fact and another page, built from a later-dated source, records a decision that replaced it, with no note on the first page. Name the page that still holds the old value first and the page that replaced it second.",
    "3. Missing link — two pages about the same subject (one rule, one task, one person, one thing) and neither links the other with `[[wiki/…]]`. Citing a source in common is not enough. A page under `wiki/answers/` is a saved answer: never list one here.",
    "4. Name without a page — a system, person, release or customer named on three or more pages with no page of its own. That is an **ontology node candidate**, not a wiki page to write; label it so.",
    "",
    "Rules:",
    "- Cite only what the pages say. If you are unsure whether two statements are about the same thing, list it under \"uncertain\" instead of asserting it.",
    "",
    "Output: a markdown list per category, each item one line: `page A` ↔ `page B` — what disagrees — the two values. End with a count per category.",
    "",
    "Then, last of all, restate the counts and item 4 for a program to read: exactly one fenced block of this shape and nothing else after it:",
    "```json",
    '{"counts":{"disagreement":0,"superseded":0,"missingLink":0,"nameWithoutPage":0,"uncertain":0},"findings":[{"code":"disagreement|superseded|missing-link","pages":["wiki/<slug>","..."],"summary":"<one sentence: what disagrees or is missing, with both values>"}],"nodeCandidates":[{"name":"<name>","kind":"domain|capability|element|person|organisation|other","pages":["wiki/<slug>","..."],"why":"<one sentence>"}]}',
    "```",
    "`counts`: the number of items you listed under each category above; a category you did not count is 0.",
    "`findings`: one entry per item under categories 1 to 3, with the pages the item touches; for `superseded` the page that holds the old value comes first. Category 4 goes to `nodeCandidates`, not here.",
    "`kind`: when the name is something the code builds — a system, a service, a component, an area of function — one of domain, capability, element. A person is `person`; a company, team or body is `organisation`; anything else (a date, a decision, a release number) is `other`. The map is the code's ontology, so people and organisations are never nodes. An empty array when there are no candidates.",
  ].join("\n");
}

/** Only domain, capability and element names can become nodes; people and organisations stay wiki names. */
export type LintCandidateKind = "domain" | "capability" | "element" | "person" | "organisation" | "other";

/** Whether a candidate of this kind may be proposed as an ontology node. */
export function isMapKind(kind: LintCandidateKind): boolean {
  return kind === "domain" || kind === "capability" || kind === "element";
}

export interface LintNodeCandidate {
  name: string;
  kind: LintCandidateKind;
  /** Wiki slugs (`wiki/<slug>`) the name appears on, as the report listed them. */
  pages: string[];
  why: string;
}

const KINDS: ReadonlySet<string> = new Set(["domain", "capability", "element", "person", "organisation", "other"]);

/** Candidates from the last fenced JSON block; prose is never parsed and a malformed block is absent. */
export interface LintCounts {
  disagreement: number;
  superseded: number;
  missingLink: number;
  nameWithoutPage: number;
  uncertain: number;
}

const COUNT_KEYS = ["disagreement", "superseded", "missingLink", "nameWithoutPage", "uncertain"] as const;

/** Counts from the same last JSON block, independent of the prose language; any bad count voids the set. */
export function parseLintCounts(text: string | null | undefined): LintCounts | null {
  const block = lastReportBlock(text);
  if (!block) return null;
  try {
    const parsed = JSON.parse(block) as { counts?: unknown };
    if (!parsed.counts || typeof parsed.counts !== "object") return null;
    const raw = parsed.counts as Record<string, unknown>;
    const out = {} as LintCounts;
    for (const key of COUNT_KEYS) {
      const value = raw[key];
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
      out[key] = value;
    }
    return out;
  } catch {
    return null;
  }
}

/** The last fenced JSON block that is the report's machine-readable tail, or `null`. */
function lastReportBlock(text: string | null | undefined): string | null {
  const source = String(text ?? "");
  const blocks = [...source.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n```/g)].map((m) => m[1] ?? "");
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!;
    if (block.includes("nodeCandidates") || block.includes('"counts"')) return block;
  }
  return null;
}

type LintFindingCode = "disagreement" | "superseded" | "missing-link";

export interface LintFinding {
  code: LintFindingCode;
  pages: string[];
  summary: string;
}

const FINDING_CODES: ReadonlySet<string> = new Set(["disagreement", "superseded", "missing-link"]);

/** Findings from the same block, one per item in the first three categories; malformed entries drop. */
export function parseLintFindings(text: string | null | undefined): LintFinding[] {
  const block = lastReportBlock(text);
  if (!block) return [];
  try {
    const parsed = JSON.parse(block) as { findings?: unknown };
    if (!Array.isArray(parsed.findings)) return [];
    const out: LintFinding[] = [];
    for (const item of parsed.findings) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const code = typeof row.code === "string" && FINDING_CODES.has(row.code) ? (row.code as LintFindingCode) : null;
      const summary = typeof row.summary === "string" ? row.summary.trim() : "";
      const pages = Array.isArray(row.pages)
        ? row.pages.filter((p): p is string => typeof p === "string").map((p) => p.trim().replace(/\.md$/, "")).filter(Boolean)
        : [];
      if (!code || !summary || pages.length === 0) continue;
      // A saved answer is never edited, so a link to or from one is no advice.
      if (code === "missing-link" && pages.some((page) => page.startsWith(`${WIKI_ANSWERS_DIR}/`))) continue;
      out.push({ code, pages, summary });
    }
    return out;
  } catch {
    return [];
  }
}

export function parseLintCandidates(text: string | null | undefined): LintNodeCandidate[] {
  const source = String(text ?? "");
  const blocks = [...source.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n```/g)].map((m) => m[1] ?? "");
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!;
    if (!block.includes("nodeCandidates")) continue;
    try {
      const parsed = JSON.parse(block) as { nodeCandidates?: unknown };
      if (!Array.isArray(parsed.nodeCandidates)) return [];
      const out: LintNodeCandidate[] = [];
      for (const item of parsed.nodeCandidates) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const name = typeof row.name === "string" ? row.name.trim() : "";
        if (!name) continue;
        const kind = typeof row.kind === "string" && KINDS.has(row.kind) ? (row.kind as LintCandidateKind) : "other";
        const pages = Array.isArray(row.pages)
          ? row.pages.filter((p): p is string => typeof p === "string").map((p) => p.trim().replace(/\.md$/, "")).filter(Boolean)
          : [];
        const why = typeof row.why === "string" ? row.why.trim() : "";
        out.push({ name, kind, pages, why });
      }
      return out;
    } catch {
      return [];
    }
  }
  return [];
}

/** Drop candidates that already became nodes: a non-wiki node titled with the name retires the row. */
export function dropCandidatesWithNodes(
  candidates: ReadonlyArray<LintNodeCandidate>,
  docs: ReadonlyArray<{ slug: string; frontmatter: Record<string, unknown> }>,
): LintNodeCandidate[] {
  const titles = new Set(
    docs
      .filter((doc) => !doc.slug.startsWith("wiki/") && typeof doc.frontmatter.kind === "string")
      .map((doc) => String(doc.frontmatter.title ?? "").trim().toLowerCase())
      .filter((title) => title !== ""),
  );
  return candidates.filter((candidate) => !titles.has(candidate.name.trim().toLowerCase()));
}

export function buildLintBrief(input: LintBriefInput): string {
  return withAnswerLanguage(composeLintBrief(input), input.locale);
}
