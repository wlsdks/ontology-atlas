import { createHash } from "node:crypto";

import { expect, type Page } from "@playwright/test";

import type { GivenAnswer } from "../../../src/shared/contract/task-asks";
import { agentsOf } from "../agent-talks";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";

export const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

export const wikiPage = (title: string) => `---\ntitle: ${title}\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: ${title}.\n---\n\n## Summary\n\n${title}.\n\n## Facts\n\n- A fact. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;

const TURN_FILES: Record<string, string> = {
  "project.md": "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n",
  "sources/architecture.docx": "Architecture evidence\n",
  "sources/features.html": "<html><body>Features evidence</body></html>\n",
};

/** The agent asks to write `path`, and writes it once it may; resolves with the ask's id. */
export async function askWrite(page: Page, path: string, content = wikiPage(path)): Promise<string> {
  const agents = agentsOf(page);
  const talk = agents.now;
  const filePath = `${VAULT_ROOT}/${path}`;
  const toolCallId = `write-${path}`;
  const ask = talk.ask({ toolCallId, title: `Write ${filePath}`, kind: "edit", status: "pending", rawInput: { file_path: filePath, content } });
  talk.whenAnswered(ask, async (isAllowed) => {
    if (!isAllowed) return;
    await page.evaluate(({ path, content }) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.mutateSource(path, content), { path, content });
    talk.became(toolCallId, "done");
  });
  return ask;
}

/** The agent writes `path` without asking, as the person's own settings of it allow. */
export async function writeUnasked(page: Page, path: string, content = wikiPage(path)): Promise<void> {
  const call = { toolCallId: `write-${path}`, title: `Write ${path}`, kind: "edit", rawInput: { file_path: `${VAULT_ROOT}/${path}`, content } };
  const talk = agentsOf(page).now;
  talk.tool({ ...call, status: "in_progress" });
  await page.evaluate(({ path, content }) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.mutateSource(path, content), { path, content });
  talk.tool({ ...call, status: "completed" });
}

/** The agent runs a command it was allowed to run, outside what Atlas can see. */
export async function runTool(page: Page, title: string): Promise<void> {
  agentsOf(page).now.tool({ toolCallId: `run-${title}`, title, kind: "execute", status: "completed", rawInput: { command: title } });
}

/** How each request was answered, by its id. */
export const answers = async (page: Page): Promise<Record<string, GivenAnswer["kind"]>> =>
  Object.fromEntries(agentsOf(page).calls.flatMap((call) => (call.method === "answered" ? [[call.params.ask, call.params.answer.kind]] : [])));

/** Agents opened, told to stop and ended. */
export const processes = async (page: Page) => {
  const agents = agentsOf(page);
  return { starts: agents.count("opened"), stops: agents.count("ended"), cancels: agents.count("stopped") };
};

type HarnessWindow = { __atlasLibraryWorkHarness?: { mutateSource(path: string, text: string): void; snapshot(): { writes: Array<{ relativePath: string }> } } };

/** What the page did to its agents, in order. */
export const harnessCalls = async (page: Page) => agentsOf(page).calls.map((call) => call.method);

/** Entries in the wiki log as the folder holds it now. */
export const logEntries = (page: Page) =>
  page.evaluate(() => {
    const files = (window as unknown as { __atlasLibraryWorkHarness?: { snapshot(): { files: Record<string, string> } } }).__atlasLibraryWorkHarness?.snapshot().files ?? {};
    return (files["wiki/_log.md"] ?? "").split("\n").filter((line) => line.startsWith("## [")).length;
  });

export const writesTo = (page: Page, path: string) =>
  page.evaluate((target) => ((window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().writes ?? []).filter((write) => write.relativePath === target).length, path);

export const rail = (page: Page) => page.getByTestId("app-nav-rail");

/** Opens the folder, presses Write wiki pages in the Library and waits for the agent to receive it. */
export async function startWritingTurn(
  page: Page,
  options: { locale?: string; writeMode?: "ask" | "auto"; leftRunning?: boolean; hearsStop?: () => boolean } = {},
): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    files: TURN_FILES, writeMode: options.writeMode ?? "ask", leftRunning: options.leftRunning, hearsStop: options.hearsStop,
    ...(options.writeMode === "auto" ? { askBeforeEveryWrite: false, placed: "in-vault" } : {}),
  });
  await openFolderFromFirstRun(page, options.locale ?? "en");
  await rail(page).getByTestId("app-nav-rail-item-library").click();
  await page.getByTestId("library-progress-continue").click();
  await expect.poll(() => harnessCalls(page), { message: "the request reaches the agent" }).toContain("asked");
  return harness;
}

/** A saved answer citing a source the folder holds, so the Library offers its Refresh. */
export const SAVED_ANSWER = "wiki/answers/retained.md";
const savedAnswer = [
  "---", "title: Which source explains the architecture?", "created_by: agent:fixture", "compiled_at: 2026-09-20T00:00:00Z",
  "sources:", "  - sources/architecture.docx", "source_hash:",
  `  sources/architecture.docx: ${createHash("sha256").update(TURN_FILES["sources/architecture.docx"]!).digest("hex")}`,
  "status: draft", "answer_thread: wiki/answers/retained", "summary: The architecture source.", "---",
  "## Summary", "The architecture source.", "## Facts", "- Architecture evidence. [[src:sources/architecture.docx#l1]]",
  "## Decisions", "## Open questions", "## Not in sources",
].join("\n");

/**
 * Opens the folder, opens its saved answer in the Library and presses Refresh, a turn that ends with
 * the Library; waits for the agent to receive it.
 */
export async function startAnswerRefresh(page: Page): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: { ...TURN_FILES, [SAVED_ANSWER]: savedAnswer } });
  await openFolderFromFirstRun(page, "en");
  await rail(page).getByTestId("app-nav-rail-item-library").click();
  await page.getByTestId("library-questions-open").click();
  await page.getByTestId("answer-refresh-again").click();
  await expect.poll(() => harnessCalls(page), { message: "the refresh reaches the agent" }).toContain("asked");
  return harness;
}

export async function goToMap(page: Page) {
  await rail(page).getByTestId("app-nav-rail-item-map").click();
  await expect(page).toHaveURL(/\/topology\//);
}
