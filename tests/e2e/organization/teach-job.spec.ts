import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness } from "../library-work-harness";
import { FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";
import { done, OTHER, requests, say, SHOP, standInForJobs, TEMPLATE } from "./taught-jobs-stand-in";

/**
 * One person's way through Teach the AI: a job taught in a sentence and an answer, another folder
 * opened in the middle of a run, the return, a run that fails, the press that goes on, the job handed
 * over in a conversation and its rules copied, and the job renamed and removed with its file, each
 * undone. The agent is the stand-in of the other organization specs; what Rust does with a job's file is in
 * `taught-jobs-stand-in.ts`.
 */
async function openFolder(page: Page, root: string) {
  await page.evaluate((root) => { (window as unknown as { __pick: string }).__pick = root; }, root);
  await page.getByTestId("vault-switch-chip").first().click();
  await page.getByTestId("vault-switch-pick-other").click();
  await expect(page.getByTestId("vault-switch-chip").first()).toContainText(root.split("/").at(-1)!);
}

test("a job is taught, waits while another folder is open, and goes on after a run that failed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: { "organization/_template.md": TEMPLATE }, runtimeIds: ["claude-acp"], listsConversations: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, {});
  const { jobs, asked } = await standInForJobs(page, harness);
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/en\/teach\//);

  const teach = page.getByTestId("teach");
  const rows = page.getByTestId("teach-row");
  const ask = page.getByTestId("teach-ask");
  await test.step("a sentence brings four made-up cases and a question", async () => {
    await page.getByRole("textbox", { name: "Which job should it learn?" }).fill("Write quotes. 200 cards are $15.");
    await page.getByTestId("teach-begin").click();
    await requests(page, harness).toBe(1);
    await say(page, harness, [
      { job: { name: "Quotes", stop: null, needs: null } },
      { questions: [{ about: "Discount", question: "How much do regulars get off?", cases: [], disagree: [] }] },
      done(1, "200 cards: $15"), done(2, "Discount: [[Discount]]", ["Discount"]), done(3, "200 cards: $15"), done(4, "200 cards: $15"),
    ]);
    await expect(rows).toHaveCount(4);
    await expect(page.getByTestId("teach-stop")).toHaveCount(0);
  });

  await test.step("an employee answers for the owner, and the file names both", async () => {
    await rows.nth(1).getByRole("button").click();
    await ask.getByRole("textbox", { name: "How much do regulars get off?" }).fill("10%");
    await ask.getByRole("textbox", { name: "Your name or role" }).fill("Manager");
    await ask.getByRole("button", { name: "Someone else decided this" }).click();
    await ask.getByRole("textbox", { name: "Who decided?" }).fill("Owner");
    await page.getByTestId("teach-keep").click();
    await requests(page, harness).toBe(2);
    await say(page, harness, [done(2, "Discount: 10%")]);
    await expect(page.getByTestId("teach-letter")).toContainText("Discount: 10%");
    await expect(page.getByTestId("teach-stop")).toHaveCount(0);
    expect(jobs[SHOP]!["organization/rules/Quotes.md"]!.rules).toMatchObject([
      { words: "Write quotes. 200 cards are $15." }, { about: "Discount", words: "10%", decidedBy: "Owner", typedBy: "Manager" },
    ]);
  });

  await test.step("another folder stops the run and has none of it", async () => {
    await page.getByTestId("teach-field").getByRole("textbox").fill("A first request\n\nA second request");
    await page.getByTestId("teach-split").getByRole("radio").last().click();
    await page.getByTestId("teach-run").click();
    await requests(page, harness).toBe(3);
    await say(page, harness, [done(5, "The first answer")], false);
    await expect(page.locator('[data-testid="teach-row"][data-state="done"]')).toHaveCount(1);
    await page.getByTestId("teach-paste").click();
    await page.getByTestId("teach-field").getByRole("textbox").fill("Half a request");
    await openFolder(page, OTHER);
    await expect(teach).toHaveAttribute("data-teach-state", "first");
    await expect(page.getByRole("tab", { name: "Quotes" })).toHaveCount(0);
  });

  await test.step("the return shows the work as it was left", async () => {
    await openFolder(page, SHOP);
    await expect(teach).toHaveAttribute("data-teach-state", "job");
    await expect(page.getByTestId("teach-field").getByRole("textbox")).toHaveValue("Half a request");
    await expect(rows.nth(0)).toHaveAttribute("data-state", "done");
    await expect(rows.nth(1)).toHaveAttribute("data-state", "left");
    await expect(page.getByTestId("teach-stop")).toHaveCount(0);
    await requests(page, harness).toBe(3);
  });

  await test.step("a run that failed says so, and going on does what is left alone", async () => {
    await page.getByTestId("teach-go-on").click();
    await requests(page, harness).toBe(4);
    await harness.refuse(page, "Internal error");
    await expect(page.getByTestId("teach-run-failed")).toBeVisible();
    await expect(rows.nth(0)).toHaveAttribute("data-state", "done");
    await page.getByTestId("teach-go-on").click();
    await requests(page, harness).toBe(5);
    await say(page, harness, [done(6, "The second answer")]);
    await expect(rows.nth(1)).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("teach-run-failed")).toHaveCount(0);
    expect(asked.slice(-2)).toEqual([["A second request"], ["A second request"]]);
  });

  const file = async () => (await harness.snapshot(page)).files["organization/rules/Quotes.md"];
  const tab = (name: string) => page.getByRole("tab", { name });
  const menu = page.getByTestId("teach-job-menu");
  const talk = page.getByTestId("teach-talk");
  const box = page.getByTestId("acp-chat-panel").getByRole("textbox");
  await test.step("the job goes into a conversation, typed and not sent, and its row says what the agent does", async () => {
    await talk.click();
    await expect(box).toHaveValue(/^Do the job “Quotes” by its rules\..+\n$/);
    await requests(page, harness).toBe(5);
    await box.press("End");
    await box.pressSequentially("orders.csv");
    await box.press("Enter");
    await requests(page, harness).toBe(6);
    await expect(talk).toContainText("Writing");
    await harness.stream(page, ["A quote for the file."], { perSecond: 60, endTurn: true });
    await expect(talk).toContainText("Answered");
  });

  await test.step("a case takes its place, and the same conversation is there after another page", async () => {
    await rows.nth(0).getByRole("button").click();
    await expect(box).toBeHidden();
    await expect(page.locator('[data-testid="teach-list"] [aria-current]')).toHaveCount(1);
    await talk.click();
    await expect(page.getByTestId("acp-chat-panel")).toContainText("A quote for the file.");
    await page.getByRole("link", { name: "Git", exact: false }).first().click();
    await expect(teach).toHaveCount(0);
    await page.goBack();
    await expect(page.getByTestId("acp-chat-panel")).toContainText("A quote for the file.");
    await expect(talk).toContainText("Answered");
    await expect(box).toHaveValue("");
  });

  await test.step("the rules go to the clipboard after a request not to guess", async () => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await tab("Quotes").click();
    await menu.getByRole("menuitem", { name: "Copy all rules" }).click();
    await expect(page.getByText("Rules copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^These are the rules we decided\.[^]+# Quotes\n\nThe rules\.$/);
  });

  await test.step("a renamed job keeps its file, and Undo gives the old bytes back", async () => {
    const before = await file();
    await tab("Quotes").click();
    await menu.getByRole("menuitem", { name: "Rename" }).click();
    await menu.getByRole("textbox", { name: "Job name" }).fill("Price letters");
    await page.keyboard.press("Enter");
    await expect(tab("Price letters")).toBeFocused();
    expect(await file()).toBe(before!.replaceAll("Quotes", "Price letters"));
    await page.keyboard.press("ControlOrMeta+z");
    await expect(tab("Quotes")).toBeVisible();
    expect(await file()).toBe(before);
  });

  await test.step("a removed job takes its file, and Undo brings back the file and the results", async () => {
    const before = await file();
    await tab("Quotes").click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(menu).toContainText("organization/rules/Quotes.md");
    await expect(menu.getByRole("button", { name: "Cancel" })).toBeFocused();
    await menu.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(teach).toHaveAttribute("data-teach-state", "first");
    expect(await file()).toBeUndefined();
    await teach.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(tab("Quotes")).toBeVisible();
    await expect(rows.nth(1)).toHaveAttribute("data-state", "done");
    expect(await file()).toBe(before);
  });
});

test("a job at rest is corrected, looked into and handed its first text on one page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedFirstRunSeen(page);
  const jobPath = "organization/rules/Quotes.md";
  const other = "organization/rules/Reports.md";
  const harness = await installLibraryWorkHarness(page, {
    files: { "organization/_template.md": TEMPLATE, [jobPath]: '---\ntype: rules\ntitle: "Quotes"\n---\n\n# Quotes\n', [other]: '---\ntype: rules\ntitle: "Reports"\n---\n\n# Reports\n' }, runtimeIds: ["claude-acp"], listsConversations: true,
  });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, {});
  const { jobs, asked } = await standInForJobs(page, harness);
  const said = { decidedBy: "Owner", typedBy: "Owner", day: "2026-12-24", question: null, replaces: null };
  jobs[SHOP]![jobPath] = { name: "Quotes", rules: [{ ...said, number: 1, about: "Quotes", words: "Write quotes.", isJobSentence: true }] };
  jobs[SHOP]![other] = { name: "Reports", rules: [{ ...said, number: 1, about: "Reports", words: "Write reports.", isJobSentence: true }] };
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/en\/teach\//);

  const field = page.getByRole("textbox", { name: "Received" });
  const panel = page.getByTestId("teach-panel-frame");
  const boxOf = async (testId: string) => (await page.getByTestId(testId).boundingBox())!;
  await expect(field).toBeFocused();
  const rest = await boxOf("teach-panel-frame");

  await test.step("the sentence is corrected in its place", async () => {
    await page.getByTestId("teach-sentence").click();
    await page.getByTestId("teach-panel").getByRole("textbox").first().fill("Write quotes. 200 cards are $15.");
    await page.getByRole("textbox", { name: "Your name or role" }).fill("Owner");
    await page.getByTestId("teach-keep").click();
    await expect(page.getByTestId("teach-sentence")).toContainText("200 cards are $15.");
  });

  await test.step("a search for what is not known is stopped, fails, and brings cases", async () => {
    await page.getByTestId("teach-find").click();
    await requests(page, harness).toBe(1);
    await expect(page.getByTestId("teach-stop")).toBeFocused();
    // The press is deaf for a moment, against a second press of what began the run.
    await expect(async () => {
      await page.getByTestId("teach-stop").click({ timeout: 500 });
      await expect(page.getByTestId("teach-find")).toBeFocused({ timeout: 100 });
    }).toPass();
    await page.getByTestId("teach-find").click();
    await requests(page, harness).toBe(2);
    await harness.refuse(page, "Internal error");
    await expect(page.getByTestId("teach-find")).toHaveText("Try again");
    await expect(panel).toHaveAttribute("aria-labelledby", /teach-tab-/);
  });

  await test.step("a rule is added", async () => {
    const words = page.getByTestId("teach-panel").getByRole("textbox").first();
    await page.getByTestId("teach-add-rule").click();
    await expect(words).toBeFocused();
    // Opened again while it still closes: the panel is the same one, and typing must go into it.
    await words.press("Escape");
    await page.getByTestId("teach-add-rule").click();
    await expect(words).toBeFocused();
    await words.fill("Delivery is $3.");
    await page.getByTestId("teach-keep").click();
    await expect(page.getByTestId("teach-rule")).toHaveText(/Delivery is \$3\./);
    await expect(page.getByTestId("teach-find")).toHaveCount(0);
  });

  await test.step("the first text opens its case, and the panel keeps its place and grows to the foot", async () => {
    await field.fill("How much are 200 cards?");
    await field.press("ControlOrMeta+Enter");
    await expect(page.getByTestId("teach-row")).toHaveCount(1);
    await expect(page.getByTestId("teach-row").getByRole("button")).toBeFocused();
    await expect(page.getByTestId("teach-rest")).toHaveCount(0);
    expect(asked.at(-1)).toEqual(["How much are 200 cards?"]);
    await expect.poll(async () => (await boxOf("teach-panel-frame")).height).toBeGreaterThan(rest.height + 100);
    const { x, y, width } = await boxOf("teach-panel-frame");
    expect({ x, y, width }).toEqual({ x: rest.x, y: rest.y, width: rest.width });
  });

  await test.step("a file is handed over in the conversation of another job at rest", async () => {
    await page.getByRole("tab", { name: "Reports" }).click();
    await expect(page.getByTestId("teach-sentence")).toHaveText(/Write reports\./);
    await page.getByTestId("teach-talk").click();
    await expect(page.getByTestId("acp-chat-panel").getByRole("textbox")).toHaveValue(/^Do the job “Reports” by its rules\./);
    await expect(page.getByTestId("teach-list")).toBeVisible();
    await expect(page.getByTestId("teach-rest")).toHaveCount(0);
  });
});
