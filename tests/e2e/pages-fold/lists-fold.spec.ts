import { expect, test, type Locator, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { installLibraryWorkHarness } from "../library-work-harness";
import { MAP_CHAT_DOOR } from "../map-chat-door";
import { navigateInApp } from "../navigate-in-app";
import { openFolderFromFirstRun } from "../open-folder";
import { FIXTURE_OVERVIEW, stubOrganizationBridge } from "../organization/organization-bridge";
import { done, requests, say, standInForJobs, TEMPLATE } from "../organization/taught-jobs-stand-in";
import { openUnknowns } from "../unknowns/unknowns-screen-harness";
import { answerCommands, expectHarnessListFirst, expectPressable, giveRoomBack, narrowPageTo, NARROWEST_PAGE, pastThePage } from "./narrow-page";

/** Harness, Needs you, Agents and Teach beside the agent's panel: what is chosen stays with its act; its list is one press away and comes back as it was left. */

const listButton = (page: Page) => page.getByTestId("page-list-button");

/** The list over the content, a row pressed in it, and the content back in its place. */
async function pickFromTheList(page: Page, list: Locator, row: Locator, content: Locator) {
  await listButton(page).click();
  await expect(list).toBeVisible();
  await expect(content).toBeHidden();
  expect(await pastThePage(page)).toEqual([]);
  await row.click();
  await expect(content).toBeVisible();
  await expect(list).toBeHidden();
}

/** The list keeps its place while it is away, on a narrow page and once the room is back. */
async function expectPlaceKept(page: Page, list: Locator, scroller: Locator, top: number) {
  await listButton(page).click();
  await scroller.evaluate((element, to) => element.scrollTo({ top: to }), top);
  const left = await scroller.evaluate((element) => element.scrollTop);
  expect(left, "the list is long enough to move").toBeGreaterThan(0);
  await listButton(page).click();
  await expect(list).toBeHidden();
  await listButton(page).click();
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(left);
}

const account = (id: string, name: string, address: string, opensNewTasks: boolean, five: number, week: number) => ({
  id, name, folder: id === "computer" ? null : `/Users/sam/.claude-${name}`, address, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks, usedIn: [],
  usage: { is: "figures", fiveHour: { percent: five, resetsAt: Date.now() + 7_500_000 }, weekly: { percent: week, resetsAt: Date.now() + 300_000_000 }, readAt: Date.now() },
});
/** Two Claude accounts with their figures, as Rust answers them. */
const answerAccounts = (page: Page) => answerCommands(page, {
  agent_accounts_list: { is: "done", value: { accounts: [account("computer", "Home", "sam@home.example", true, 43, 12), account("work", "Work", "samantha.long-name@work.example", false, 100, 88)], chosen: null } },
  agent_sign_in: { is: "program", path: "/bin/claude", version: "2.1.358", signIn: { is: "signedIn", address: "sam@home.example" }, before: null, sameAs: null },
});
const agentCli = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, label, description: "A local agent", verified: true, icon: null, brandInk: null, website: "https://example.com", license: null, 
  cliPath: `/fixture/bin/${id}`, state: "ready", ...extra,
});

test("the Harness shows its answer until a file is asked for, then keeps that file, its list one press away", async ({ page }) => {
  await installHarnessRuntime(page);
  await mountHarnessVault(page);
  await page.goto("/en/architecture/?view=context");
  const list = page.locator("[data-harness-pane=list]");
  const file = page.getByTestId("harness-detail-pane");
  await expect(file).toBeVisible({ timeout: 30_000 });
  await expect(listButton(page)).toBeHidden();

  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(page.getByTestId("harness-answer")).toBeVisible();
  await expect(file, "a file nobody asked for covers the answer").toBeHidden();
  await expect(listButton(page)).toHaveText(/^Files\d+$/);
  await listButton(page).click();
  await expect(list).toBeHidden();
  await expect(file).toBeVisible();
  await expectPressable(page.getByTestId("harness-tool-chip"));
  expect(await pastThePage(page)).toEqual([]);
  const row = list.locator("[data-option-key]").nth(1);
  const key = await row.getAttribute("data-option-key");
  await pickFromTheList(page, list, row, file);
  await expectPlaceKept(page, list, list, 60);
  await expect(list.locator(`[data-option-key="${key}"]`)).toHaveAttribute("aria-selected", "true");
  await giveRoomBack(page);
  await expect(list).toBeVisible();
  await expect(file).toBeVisible();

  await page.goto("/en/architecture/?view=checks");
  await expect(page.getByTestId("checks-path-band")).toBeVisible({ timeout: 30_000 });
  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(listButton(page), "Hooks & CI has one pane and nothing to fold").toBeHidden();
  await expectPressable(list.locator("[role=tabpanel] [data-option-key]").first());
  expect(await pastThePage(page)).toEqual([]);
});

test("the Harness starts Experiments with its records, and a press opens one", async ({ page }) => {
  const record = (at: number) => ["---", `title: Do smaller tasks cost less, round ${at}`, "doc_type: experiment", "status: historical", "area: agents", `id: 2026-12-1${at}-smaller-tasks`, `date: 2026-12-1${at}`, "subjects:", "  - implementer", "method: comparison", "metrics:", "  tokens_per_task: 41000", "verdict: fixed", "---", "", "# Do smaller tasks cost less", "", "## Question", "", "Whether a smaller task costs less to finish.", ""].join("\n");
  await installHarnessRuntime(page, { sourceOverrides: Object.fromEntries([1, 2, 3].map((at) => [`docs/experiments/2026-12-1${at}-smaller-tasks.md`, record(at)])) });
  await mountHarnessVault(page);
  await page.goto("/en/architecture/?view=experiments");
  await expectHarnessListFirst(page, page.getByTestId("harness-experiments-pane"), page.getByTestId("harness-experiments-row").nth(1), "Experiments3");
});

test("Needs you keeps the item and its answers, and the button carries what has stopped", async ({ page }) => {
  const harness = await installLibraryWorkHarness(page, {});
  await answerCommands(page, {
    for_you_rows: ({
      kept: [],
      documents: [],
      questions: Array.from({ length: 40 }, (_, at) => ({ slug: `capabilities/c-${at}`, line: 8, statement: `Is part ${at} cached per region?`, name: `Part ${at}`, domain: null })),
    }),
  });
  await openFolderFromFirstRun(page, "en");
  await page.goto("/en/topology/?guides=off");
  await page.getByTestId(MAP_CHAT_DOOR).click();
  const chat = page.getByTestId("agent-talk-panel");
  await expect(chat).toHaveAttribute("data-talk-status", "ready");
  await chat.getByRole("textbox").fill("Write the architecture page.");
  await page.getByTestId("talk-send").click();
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId("talk-permission-card")).toBeVisible();
  // The panel would stand beside the page too, and this starts from the page's whole width.
  await page.keyboard.press("ControlOrMeta+j");
  await expect(chat).toBeHidden();
  await page.getByTestId("app-nav-rail-item-forYou").click();
  const queue = page.getByTestId("for-you-queue");
  const stage = page.getByTestId("for-you-stage");
  await expect(queue).toBeVisible();
  await expect(listButton(page)).toBeHidden();

  // The rail names the pressed tile until the pointer leaves it.
  await page.mouse.move(900, 600, { steps: 8 });
  await expect(page.getByRole("tooltip").filter({ hasText: "What waits for you" })).toHaveCount(0);
  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(queue).toBeHidden();
  await expect(stage).toBeVisible();
  await expectPressable(page.getByTestId("for-you-action"));
  await expect(listButton(page)).toContainText("Waiting");
  expect(await pastThePage(page)).toEqual([]);

  await pickFromTheList(page, queue, page.getByTestId("for-you-row").nth(3), stage);
  await expect(stage.getByRole("heading", { name: /^Is part \d+ cached per region\?$/ })).toBeVisible();
  const said = page.getByTestId("for-you-head").or(page.getByTestId("page-list-alarm")).filter({ visible: true });
  await expect(said, "the stopped agent is told of, in the title bar or on the button").toHaveCount(1);
  await expect(page.locator("[data-page-header-bar]")).toContainText("stopped");
  await listButton(page).click();
  await page.getByTestId("for-you-more-questions").click();
  await listButton(page).click();
  await expectPlaceKept(page, queue, queue.locator("[data-pane-scroll=rows]"), 200);
  await page.keyboard.press("j");
  await expect(queue, "the arrows stay in the list").toBeVisible();
});

test("the MCP tab keeps the agent's file and its press", async ({ page }) => {
  await installDesktopRailRuntime(page, {});
  await mountDesktopVault(page, "en");
  await page.getByTestId("app-nav-rail-item-agents").click();
  await page.getByTestId("agents-tab-mcp").click();
  const plate = page.locator('[data-testid^="agents-lane-mcp-"]');
  const rows = page.locator("[data-agent-row]");
  await expect(plate).toBeVisible();
  await expect(listButton(page)).toBeHidden();

  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(rows.first()).toBeHidden();
  await expect(plate).toBeVisible();
  await expect(plate.getByRole("button").first()).toBeVisible();
  await expect(listButton(page)).toHaveText(`Agents${await rows.count()}`);
  expect(await pastThePage(page)).toEqual([]);
  const about = page.getByTestId("agent-connect-server-line");
  await page.locator("[data-testid=agents-mcp] button[aria-describedby], main button[aria-describedby]").filter({ visible: true }).first().hover();
  await expect.poll(() => about.evaluate((line) => line.checkVisibility({ opacityProperty: true }))).toBe(true);
  expect(await pastThePage(page), "what the server does is read whole").toEqual([]);
  const id = await rows.nth(1).getAttribute("data-agent-row");
  await pickFromTheList(page, rows.first(), rows.nth(1), plate);
  await expect(page.getByTestId(`agents-lane-mcp-${id}`)).toBeVisible();

  await page.getByTestId("agents-tab-agents").click();
  await expect(listButton(page), "a tab with no list has no button").toHaveCount(0);
});

for (const locale of ["en", "ja"]) test(`the Agents tab keeps every account's figures and its tabs in reach (${locale})`, async ({ page }) => {
  const runtimes = [agentCli("claude-acp", "Claude Code"), agentCli("codex-acp", "Codex"), agentCli("other", "Other agent", { state: "cli-missing", cliPath: null })];
  await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
  await answerAccounts(page);
  await mountDesktopVault(page, locale);
  await page.getByTestId("app-nav-rail-item-agents").click();
  await page.getByTestId("agents-tab-agents").click();
  const limits = page.getByTestId("agents-account-limit");
  await expect(limits).toHaveCount(4, { timeout: 30_000 });
  await narrowPageTo(page, NARROWEST_PAGE);
  // Read before any press: a press scrolls a tab out from under the search field.
  const search = (await page.getByTestId("agents-shelf-search").boundingBox())!;
  for (const tab of ["agents", "mcp", "models"]) {
    const box = (await page.getByTestId(`agents-tab-${tab}`).boundingBox())!;
    expect(box.x + box.width, `the ${tab} tab stands clear of the search field`).toBeLessThanOrEqual(search.x);
  }
  await expectPressable(page.getByTestId("agents-find-again"));
  await expect(page.getByTestId("agents-shelf-search")).toBeInViewport({ ratio: 1 });
  expect(await limits.evaluateAll((all) => all.flatMap((limit) => [limit, ...limit.querySelectorAll("*")]).filter((part) => !part.classList.contains("sr-only") && part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0).map((part) => part.textContent))).toEqual([]);
  expect(await pastThePage(page)).toEqual([]);
});

test("Teach keeps the case that is read, with its rules under it", async ({ page }) => {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: { "organization/_template.md": TEMPLATE }, runtimeIds: ["claude-acp"] });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, {});
  await standInForJobs(page, harness);
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/en\/teach\//);
  await page.getByRole("textbox", { name: "Which job should it learn?" }).fill("Write quotes. 200 cards are $15.");
  await page.getByTestId("teach-begin").click();
  await requests(page, harness).toBe(1);
  await say(page, harness, [
    { job: { name: "Quotes", stop: null, needs: null } } as never,
    { questions: [{ about: "Discount", question: "How much do regulars get off?", cases: [], disagree: [] }] } as never,
    done(1, "200 cards: $15"), done(2, "Discount: [[Discount]]", ["Discount"]), done(3, "200 cards: $15"), done(4, "200 cards: $15"),
  ]);
  await page.getByTestId("teach-row").nth(3).waitFor();
  await narrowPageTo(page, NARROWEST_PAGE);
  const list = page.getByTestId("teach-list");
  const read = page.getByTestId("teach-page");
  await expect(list).toBeHidden();
  await pickFromTheList(page, list, page.locator("[data-case]").nth(1), read);
  await expect(read).toBeVisible();
  await expect(list).toBeHidden();
  await expect(listButton(page)).toHaveText("Cases4");
  expect(await pastThePage(page)).toEqual([]);
  const letter = (await page.getByTestId("teach-received").boundingBox())!;
  const rules = (await page.locator("#teach-rules-heading, [data-testid=teach-rules]").first().boundingBox())!;
  expect(rules.y, "the rules stand under the case").toBeGreaterThan(letter.y + letter.height);
  await pickFromTheList(page, list, page.locator("[data-case]").nth(2), read);
  await giveRoomBack(page);
  await expect(list).toBeVisible();
  await expect(read).toBeVisible();
});

test("a project's presses stand under its name", async ({ page }) => {
  await installDesktopRailRuntime(page, {});
  await mountDesktopVault(page, "en");
  await navigateInApp(page, "/en/project/fallback/?slug=storefront");
  const header = page.getByTestId("project-detail-header");
  await expect(header).toBeVisible({ timeout: 30_000 });
  await narrowPageTo(page, NARROWEST_PAGE);
  const [text, acts] = await header.evaluate((element) => [...element.children].map((child) => child.getBoundingClientRect().toJSON() as DOMRect));
  expect(acts!.y).toBeCloseTo(text!.y + text!.height + 12, 0);
  expect(acts!.x).toBeCloseTo(text!.x, 0);
  await expect.poll(() => pastThePage(page), "the map's columns are laid out again for the room they have").toEqual([]);
});

test("Documents starts with its list closed, and its own button opens it", async ({ page }) => {
  await installDesktopRailRuntime(page, {});
  await mountDesktopVault(page, "en");
  await navigateInApp(page, "/en/docs/");
  const list = page.getByTestId("docs-vault-doc-list");
  await expect(list).toBeVisible({ timeout: 30_000 });
  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(list).toBeHidden();
  await expect(listButton(page)).toHaveCount(0);
  await page.locator('[data-docs-header-zone="identity"] button[aria-expanded="false"]').click();
  await expect(list).toBeVisible();
  await giveRoomBack(page);
  await expect(list).toBeVisible();
  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(list, "a narrow page starts closed each time").toBeHidden();
});

test("Unverified gives its figures their own line and the question the height", async ({ page }) => {
  await openUnknowns(page, Array.from({ length: 12 }, (_, at) => ({ slug: `capabilities/c-${at}`, line: 10, statement: `Should an archive of ${at} be readable without Atlas, by a person who has only a text editor?`, state: at < 2 ? "question" as const : "unread" as const, paths: [] })));
  await page.goto("/en/changes/?view=unverified&guides=off");
  await page.getByTestId("unknowns-list").waitFor({ timeout: 30_000 });
  await page.getByRole("option").first().click();
  await narrowPageTo(page, NARROWEST_PAGE);
  const check = (await page.getByTestId("unknowns-settle").boundingBox())!;
  const figure = page.getByTestId("unknowns-figure-question");
  await expectPressable(figure);
  const box = (await figure.boundingBox())!;
  expect(box.y).toBeCloseTo(check.y + check.height + 8, 0);
  expect(box.x, "its mark stands on the page's own left line").toBeCloseTo((await page.getByTestId("unknowns-lead").boundingBox())!.x - 10, 0);
  await page.getByTestId("unknowns-answer-form").getByRole("textbox").first().fill("Yes, it is plain Markdown.");
  await expectPressable(page.getByTestId("unknowns-record-answer"));
  expect(await pastThePage(page)).toEqual([]);
});
