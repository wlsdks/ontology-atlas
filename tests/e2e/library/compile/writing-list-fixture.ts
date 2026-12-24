import { expect, type Page } from "@playwright/test";

import { installLibraryWorkHarness, type LibraryWorkHarness } from "../../library-work-harness";
import { digest } from "../answers/library-question-desk-harness";

/** A shop's six sources, and the page the agent writes from each. */
export interface ShopSources {
  files: Record<string, string>;
  sources: readonly string[];
  /** The page file and text of each source, in the sources' order. */
  pages: ReadonlyMap<string, { path: string; text: string; title: string }>;
}

const KO: readonly [file: string, title: string, summary: string][] = [
  ["고객지원-회의록-2026-10-06.md", "고객지원 회의록 2026-10-06", "9월 환불 지연의 원인과 반품 상자 기록 시점을 다룬 2026년 10월 6일 고객지원 주간 회의"],
  ["원두-보관-안내.md", "원두 보관 안내", "볶은 원두의 보관 온도와 습도, 판매 기한, 봉투 표기를 적은 안내"],
  ["월별-환불.csv", "월별 환불", "2026년 6월부터 10월까지의 월별 주문 수, 환불 건수, 환불 금액, 평균 처리일"],
  ["창고-인터뷰-2026-10-20.txt", "창고 인터뷰 2026-10-20", "반품 상자 기록이 늦어지는 까닭과 환불 기한에 대해 창고 담당 배도윤이 한 말"],
  ["환불-규정-2026-03.md", "환불 규정 2026-03 (이전 규정)", "2026년 3월 2일에 승인됐고 9월 개정 규정으로 대체된 온라인 주문 환불 규정"],
  ["환불-규정-2026-09.md", "환불 규정 2026-09 (개정)", "2026년 9월 15일에 승인되어 3월 규정을 대체한 온라인 주문 환불 규정"],
];
const EN: readonly [file: string, title: string, summary: string][] = [
  ["bean-storage-guide.md", "Bean storage guide", "The temperature and humidity roasted beans are kept at, how long they sell, and what the bag says"],
  ["monthly-refunds.csv", "Monthly refunds", "Orders, refunds, amounts and average days for each month from June to October 2026"],
  ["refund-rule-2026-03.md", "Refund rule 2026-03 (replaced)", "The rule for online orders approved on March 2, 2026 and replaced in September"],
  ["refund-rule-2026-09.md", "Refund rule 2026-09", "The rule for online orders approved on September 15, 2026, which replaced the one of March"],
  ["support-minutes-2026-10-06.md", "Support meeting 2026-10-06", "Why refunds were late in September and when returned boxes are recorded"],
  ["warehouse-interview-2026-10-20.txt", "Warehouse interview 2026-10-20", "What Doyun said about why returned boxes are recorded late"],
];

export function shopSources(locale: "ko" | "en"): ShopSources {
  const files: Record<string, string> = { "project.md": "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Shop\nslug: shop\n---\n# Shop\n" };
  const pages = new Map<string, { path: string; text: string; title: string }>();
  for (const [file, title, summary] of locale === "ko" ? KO : EN) {
    const source = `sources/${file}`;
    files[source] = `${title}\n\n${summary}\n`;
    const text = [
      "---", `title: ${title}`, "created_by: agent:claude-acp", "compiled_at: 2026-12-24T01:00:00Z", "sources:", `  - ${source}`,
      "source_hash:", `  ${source}: ${digest(files[source]!)}`, "status: draft", `summary: ${summary}`, "---",
      `## Summary\n\n${summary} [[src:${source}#l3]]\n\n## Facts\n\n- ${summary} [[src:${source}#l3]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`,
    ].join("\n");
    pages.set(source, { path: `wiki/${file.replace(/\.[^.]+$/, "")}.md`, text, title });
  }
  return { files, sources: [...pages.keys()], pages };
}

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";
let calls = 0;

/** Opens the Sources home of `files` and presses the write button; resolves once the agent has the request. */
export async function startWriting(page: Page, files: Record<string, string>, locale: "ko" | "en"): Promise<LibraryWorkHarness> {
  const harness = await installLibraryWorkHarness(page, { files, runtimeId: "claude-acp", writesNow: true });
  await page.goto(`/${locale}/`);
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail-item-library").click();
  await page.getByTestId("library-progress-continue").click();
  await expect.poll(async () => (await harness.snapshot(page)).calls.map((call: { method: string }) => call.method)).toContain("session/prompt");
  return harness;
}

/** The agent begins to read or write `path`; the returned call ends it. */
export async function beginTool(page: Page, harness: LibraryWorkHarness, does: "Read" | "Write", path: string, content?: string) {
  const toolCallId = `list-${(calls += 1)}`;
  const kind = does === "Read" ? "read" : "edit";
  const rawInput = { file_path: `${VAULT_ROOT}/${path}`, ...(content === undefined ? {} : { content }) };
  await harness.tool(page, { toolCallId, title: `${does} ${path}`, kind, status: "in_progress", rawInput });
  return async (status: "completed" | "failed" = "completed") => {
    if (status === "completed" && content !== undefined) await harness.writeFiles(page, { [path]: content });
    await harness.tool(page, { toolCallId, title: `${does} ${path}`, kind, status, rawInput });
  };
}
