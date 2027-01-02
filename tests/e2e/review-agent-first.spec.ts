import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { installAgentTalks, type AgentTalks } from "./agent-talks";
import { expectToFit, installMapCheckBridge, recheckCommits, words, type MapCheckFixture } from "./automations-map-check-fixture";
import { FIT_LOCALES } from "./locales";
import { navigateInApp, visitInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { SMALLEST_WINDOW } from "./page-fit";
import { waitForPageSettled } from "./settle";

/**
 * Review handed to an agent: one press has it read up to ten documents, and it leaves a person what is wrong and what it
 * could not tell. What it writes is the mark alone; a document's words change only on a person's press.
 */

const CONCEPTS = [
  ["refund", "Give money back", "Money goes back to the card it came from.", "A refund is sent once, and a second request for the same payment is refused.", "- A refund over 500 needs a second person."],
  ["invoice", "Send an invoice", "An invoice is numbered as it is made.", "It goes out by email within a minute.", "- The number never has a gap."],
  ["retry", "Try a failed payment again", "A failed payment is tried three times.", "The first try comes after an hour, the next after a day.", "- A card reported stolen is never tried again."],
  ...["address", "basket", "currency", "discount", "export", "fee", "gift", "history", "import", "journal", "key"].map((name) => [name, `Keep the ${name}`, `The ${name} is kept with the order.`, `Changing the ${name} makes a new order.`, `- The ${name} is shown on the receipt.`]),
] as [string, string, string, string, string][];

/** Enough of a document that its last sentence begins below the pane. */
const HOW_IT_IS_DECIDED = ["## How it is decided", "", ...Array.from({ length: 12 }, (_, at) => [`Step ${at + 1} asks whether the payment was settled, whether the person who asks may ask, and whether the bank still takes it back. Where one of them is not so, nothing is sent and the request says why.`, ""]).flat()];

const documentOf = ([slug, title, first, second, bullet]: (typeof CONCEPTS)[number]) =>
  ["---", "kind: capability", `title: ${title}`, "domain: domains/billing", `path: src/${slug}.ts`, "---", "", `${first} ${second} (\`src/${slug}.ts:L1-L3\`)`, "", ...(slug === "refund" ? HOW_IT_IS_DECIDED : []), "## Includes", "", bullet, ""].join("\n");

const SENT_ONCE = "A refund is sent once, and a second request for the same payment gets the first answer again.";
const REPLACEMENT = "- A refund over 200 needs a second person.";

function answerTo(brief: string): string {
  const slugs = [...brief.matchAll(/^## Concept \d+: (\S+)$/gm)].map(([, slug]) => slug!);
  const answers = slugs.map((slug) => {
    if (slug === "capabilities/refund") return { slug, verdict: "outdated", reason: "The limit in src/refund.ts went from 500 to 200.", edits: [{ passage: "A refund is sent once, and a second request for the same payment is refused.", replacement: SENT_ONCE }, { passage: "- A refund over 500 needs a second person.", replacement: REPLACEMENT }] };
    if (slug === "capabilities/invoice") return { slug, verdict: "outdated", reason: "src/invoice.ts now sends it in a nightly run.", edits: [{ passage: "It goes out by email within a minute.", replacement: "It always goes out by email in the nightly run." }] };
    if (slug === "capabilities/retry") return { slug, verdict: "unsure", reason: "The times are read from a setting that is not in this repository.", passage: "The first try comes after an hour, the next after a day." };
    return { slug, verdict: "accurate", reason: "The change only renames a helper this description does not name." };
  });
  return `\`\`\`json\n${JSON.stringify({ answers })}\n\`\`\``;
}

/** The second agent finds the one place that breaks an "always". */
function secondRead(brief: string): string {
  const checks = brief.split(/^## Correction \d+: /m).slice(1).map((correction, at) => (correction.includes("It always goes out")
    ? { id: at + 1, holds: false, reason: "src/invoice.ts sends an urgent invoice at once, so “always” is false." }
    : { id: at + 1, holds: true, reason: "" }));
  return `\`\`\`json\n${JSON.stringify({ checks })}\n\`\`\``;
}

const isSecondRead = (brief: string) => brief.includes("## Correction 1");

async function openReview(page: Page, locale: string, agent: (brief: string) => string | null, fixture: MapCheckFixture = {}): Promise<AgentTalks> {
  await installMapCheckBridge(page, {
    docs: Object.fromEntries(CONCEPTS.map((concept) => [`capabilities/${concept[0]}.md`, documentOf(concept)])),
    stalePaths: CONCEPTS.map(([slug]) => `src/${slug}.ts`),
    isAgentSignedIn: true,
    ...fixture,
  });
  const talks = await installAgentTalks(page, {
    onAsked: (talk, brief) => {
      const reply = agent(brief);
      if (reply !== null) talk.answers(reply);
    },
  });
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/changes/`);
  await expect(page.getByTestId("review-handover")).toBeVisible({ timeout: 30_000 });
  return talks;
}

const readsAll = (brief: string) => (isSecondRead(brief) ? secondRead(brief) : answerTo(brief));

/** The fourteen questions take two presses. */
async function readInTwoPresses(page: Page) {
  await page.getByTestId("review-handover-start").click();
  await expect(page.getByTestId("review-handover")).toHaveAttribute("data-state", "more", { timeout: 30_000 });
  await page.getByTestId("review-handover-start").click();
  await expect(page.getByTestId("review-handover")).toHaveCount(0, { timeout: 30_000 });
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await waitForPageSettled(page);
  await expect(page.locator('[data-testid="review-answers"] [aria-disabled="true"]'), "the list has stood long enough to be pressed").toHaveCount(0);
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

const fileOf = (page: Page, path: string) => page.evaluate((name) => (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles[name], path);
const heap = (page: Page, name: string) => page.locator(`[data-testid="review-heap"][data-heap="${name}"]`);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1728, height: 1085 });
});

for (const locale of FIT_LOCALES) {
  test(`an agent reads what waits and leaves what is wrong or unsure, in ${locale}`, async ({ page }, testInfo) => {
    const t = words(locale, "changeBriefing.review");
    const talks = await openReview(page, locale, readsAll);
    await capture(page, testInfo, `${locale}-1-before`);
    await expectToFit(page, '[data-testid="recheck-section"]', `the hand-over in ${locale}`);
    await page.setViewportSize({ width: 1728, height: 1085 });

    await expect(page.getByTestId("review-handover-start")).toHaveText(t("handover.press", { agent: "Claude Code", count: 10 }));
    await page.getByTestId("review-handover-start").click();
    const card = page.getByTestId("review-handover");
    await expect(card).toHaveAttribute("data-state", "more", { timeout: 30_000 });
    await expect(card).toContainText(t("handover.progress", { read: 10, left: 4 }));
    await expect(page.getByTestId("review-handover-start")).toHaveText(t("handover.again", { agent: "Claude Code", count: 4 }));
    await expect(heap(page, "unread"), "what waits for another press keeps its name").toContainText("4");
    await capture(page, testInfo, `${locale}-1-one-press`);
    expect(talks.asked.filter((brief) => !isSecondRead(brief)), "nothing more goes out before another press").toHaveLength(1);
    await expectToFit(page, '[data-testid="recheck-section"]', `what one press left in ${locale}`);
    await page.setViewportSize({ width: 1728, height: 1085 });

    await page.getByTestId("review-handover-start").click();
    await expect(card).toHaveCount(0, { timeout: 30_000 });
    const sent = talks.asked.filter((brief) => !isSecondRead(brief)).flatMap((brief) => [...brief.matchAll(/^## Concept \d+: (\S+)$/gm)].map(([, slug]) => slug));
    expect(new Set(sent).size, "no description is sent twice").toBe(sent.length);
    await expect(heap(page, "wrong")).toContainText(t("heaps.wrong"));
    await expect(heap(page, "unsure")).toContainText(t("heaps.unsure"));
    await expect(page.getByTestId("review-confirmed")).toContainText("11");
    await expect(heap(page, "unread")).toHaveCount(0);
    await expect(page.getByTestId("changes-tab-recheck")).toContainText("3");
    expect(talks.asked, "ten documents a run, and each run's corrections read once more").toHaveLength(4);
    expect(await fileOf(page, "capabilities/refund.md"), "the agent changes no sentence").toContain("over 500");
    await capture(page, testInfo, `${locale}-2-after`);
    for (const [width, height] of [[1920, 1050], [2400, 1300]]) {
      await page.setViewportSize({ width: width!, height: height! });
      await capture(page, testInfo, `${locale}-2-after-${width}`);
    }
    await expectToFit(page, '[data-testid="recheck-section"]', `what an agent left in ${locale}`);
  });
}

test("a correction goes into the document on a press, and a doubted one gives way to the reason", async ({ page }, testInfo) => {
  const t = words("en", "changeBriefing.review");
  await openReview(page, "en", readsAll);
  await readInTwoPresses(page);
  await expect(heap(page, "wrong")).toContainText("2", { timeout: 30_000 });
  await page.getByTestId("review-row").filter({ hasText: "Give money back" }).click();
  const edited = page.getByTestId("review-question").locator("[data-edited]");
  await expect(edited).toHaveCount(2);
  await expect(page.getByTestId("review-evidence")).toHaveText(t("reading.wrong", { agent: "Claude Code", count: 2 }));
  await expect(edited.first(), "a long document opens at the first words that would change").toBeInViewport();
  await expect(edited.last(), "the second place is out of view, so a press leads to it").not.toBeInViewport();
  await page.getByTestId("review-next-edit").click();
  await expect(edited.last()).toBeInViewport();
  await expect(page.getByTestId("review-accept")).toHaveText(t("correction.accept", { count: 2 }));
  await capture(page, testInfo, "3-two-places");
  const before = (await recheckCommits(page)).length;
  await page.getByTestId("review-accept").click();
  await expect(page.getByTestId("recheck-settled").getByRole("status")).toHaveText(t("correction.done", { concept: "Give money back" }));
  const commits = await recheckCommits(page);
  expect(commits).toHaveLength(before + 1);
  expect(await fileOf(page, "capabilities/refund.md")).toContain(REPLACEMENT);
  await page.getByTestId("recheck-undo").click();
  await expect(page.getByTestId("review-row").filter({ hasText: "Give money back" }), "what the agent said of it stands again").toContainText("No longer right");
  expect(await fileOf(page, "capabilities/refund.md")).toContain("over 500");

  await page.getByTestId("review-row").filter({ hasText: "Send an invoice" }).click();
  await expect(page.getByTestId("review-doubt")).toContainText("urgent invoice");
  await expect(page.getByTestId("review-accept")).toHaveCount(0);
  await expect(page.getByTestId("review-question").locator("ins[data-withheld]").first(), "no press writes these words").toBeVisible();
  await capture(page, testInfo, "3-doubted");

  await page.getByTestId("review-wrong").click();
  const field = page.getByTestId("review-own-words").getByRole("textbox");
  await field.fill("An urgent one goes out at once, any other in the nightly run.");
  await expect(page.getByTestId("review-still-right"), "no other answer stands beside the words being written").toHaveCount(0);
  await capture(page, testInfo, "3-own-words");
  await visitInApp(page, "/en/git/");
  await visitInApp(page, "/en/changes/");
  await page.getByTestId("review-row").filter({ hasText: "Send an invoice" }).click();
  await expect(field, "what was typed waits").toHaveValue("An urgent one goes out at once, any other in the nightly run.");
  await page.getByTestId("review-own-save").click();
  await expect.poll(() => fileOf(page, "capabilities/invoice.md")).toContain("An urgent one goes out at once");
  await page.getByTestId("review-row").filter({ hasText: "Try a failed payment again" }).click();
  await capture(page, testInfo, "4-unsure");
});

test("what is right stays to be looked at, and Undo makes it a question again", async ({ page }, testInfo) => {
  await openReview(page, "en", readsAll);
  await readInTwoPresses(page);
  await expect(page.getByTestId("review-confirmed")).toContainText("11", { timeout: 30_000 });
  await page.getByTestId("review-confirmed").getByRole("button").first().click();
  await page.getByTestId("review-confirmed-row").filter({ hasText: "Keep the basket" }).click();
  await expect(page.getByTestId("review-confirmed-pane")).toContainText("only renames a helper");
  await expect(page.getByTestId("review-confirmed-pane").getByTestId("recheck-changes"), "the change it was read against stands beside it").toContainText("reserve()");
  await capture(page, testInfo, "5-confirmed");
  await page.getByTestId("review-confirmed-undo").click();
  await expect(page.getByTestId("review-row").filter({ hasText: "Keep the basket" })).toBeVisible();
  await expect(page.getByTestId("review-confirmed")).toContainText("10");
});

test("a person answers while the agent reads, leaves, comes back and stops it", async ({ page }, testInfo) => {
  let runs = 0;
  const talks = await openReview(page, "en", (brief) => (isSecondRead(brief) ? secondRead(brief) : (runs += 1) === 1 ? answerTo(brief) : null));
  await page.getByTestId("review-handover-start").click();
  await expect(page.getByTestId("review-handover")).toHaveAttribute("data-state", "more", { timeout: 30_000 });
  await page.getByTestId("review-handover-start").click();
  await expect(page.getByTestId("review-handover")).toHaveAttribute("data-state", "reading");
  await capture(page, testInfo, "6-reading");
  await page.getByTestId("review-row").filter({ hasText: "Keep the key" }).click();
  await page.getByTestId("review-still-right").click();
  await expect.poll(() => fileOf(page, "capabilities/key.md")).toContain("evidence_checked");
  await visitInApp(page, "/en/git/");
  await visitInApp(page, "/en/changes/");
  await expect(page.getByTestId("review-handover")).toHaveAttribute("data-state", "reading");
  await page.getByTestId("review-handover-stop").click();
  await expect(page.getByTestId("review-handover")).toHaveAttribute("data-state", "stopped", { timeout: 30_000 });
  await expect(heap(page, "unread"), "what no agent has read keeps its name").toContainText("3");
  await expect(page.getByTestId("changes-tab-recheck")).toContainText("4");
  await capture(page, testInfo, "7-stopped");
  expect(talks.working).toBeUndefined();
});

test("a first press that read nothing is offered again as a first one", async ({ page }) => {
  const t = words("en", "changeBriefing.review");
  await openReview(page, "en", () => "I could not read them.");
  await page.getByTestId("review-handover-start").click();
  await expect(page.getByTestId("review-handover")).toHaveAttribute("data-state", "unreadable", { timeout: 30_000 });
  await expect(page.getByTestId("review-handover-start")).toHaveText(t("handover.press", { agent: "Claude Code", count: 10 }));
});

test("with main checked out the answers wait on a branch of their own", async ({ page }, testInfo) => {
  await openReview(page, "en", readsAll, { branch: "main", droppedAside: ["capabilities/basket.md"] });
  await expect(page.getByTestId("review-aside-dropped")).toContainText("corrected words of these documents were left out");
  await expect(page.getByTestId("review-aside-dropped").getByRole("link", { name: "Keep the basket" })).toBeVisible();
  await expect(page.getByTestId("review-aside-merge"), "there is nothing to merge yet").toHaveCount(0);
  await readInTwoPresses(page);
  await expect(page.getByTestId("review-aside")).toContainText("11", { timeout: 30_000 });
  expect(await fileOf(page, "capabilities/basket.md"), "the checkout stays as it was").not.toContain("evidence_checked");
  await expect(page.getByTestId("review-aside")).toContainText("atlas/recheck");
  await capture(page, testInfo, "8-aside");

  await page.getByTestId("review-row").filter({ hasText: "Give money back" }).click();
  await page.getByTestId("review-accept").click();
  await expect(page.getByTestId("review-aside")).toContainText("12");
  expect(await fileOf(page, "capabilities/refund.md"), "a correction too waits for the merge").toContain("over 500");
});

test("when nothing is wrong, the page says who read it and leads to what was read", async ({ page }, testInfo) => {
  const allRight = (brief: string) => `\`\`\`json\n${JSON.stringify({ answers: [...brief.matchAll(/^## Concept \d+: (\S+)$/gm)].map(([, slug]) => ({ slug, verdict: "accurate", reason: "The change only renames a helper this description does not name." })) })}\n\`\`\``;
  await openReview(page, "en", allRight);
  const list = page.getByTestId("review-list");
  const at = (await list.boundingBox())!.x;
  await readInTwoPresses(page);
  await expect(page.getByTestId("review-nothing-left")).toContainText("Claude Code found nothing this change made wrong in 14 descriptions", { timeout: 30_000 });
  expect((await list.boundingBox())!.x, "the list stays where it was").toBe(at);
  await capture(page, testInfo, "11-all-right");
  await page.getByTestId("review-confirmed-look").click();
  await expect(page.getByTestId("review-confirmed-row")).toHaveCount(14);
  await expect(page.getByTestId("review-confirmed-pane")).toBeVisible();
});

test("a narrow pane keeps the reason, the words that would change and the code together", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1200, height: 1050 });
  await openReview(page, "en", readsAll);
  await readInTwoPresses(page);
  await expect(heap(page, "wrong")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("review-row").filter({ hasText: "Give money back" }).click();
  await expect(page.getByTestId("review-asked")).toBeInViewport();
  await expect(page.getByTestId("review-question").locator("[data-edited]")).toHaveCount(2);
  for (const edited of await page.getByTestId("review-question").locator("[data-edited]").all()) await expect(edited).toBeInViewport();
  await expect(page.getByTestId("review-code")).toBeInViewport();
  await capture(page, testInfo, "12-narrow");
  await page.getByTestId("review-whole-text").click();
  await expect(page.getByText("Step 12 asks")).toBeVisible();
});

test("the hand-over fits the smallest window", async ({ page }, testInfo) => {
  await page.setViewportSize(SMALLEST_WINDOW);
  await openReview(page, "en", readsAll);
  await expect(page.getByTestId("review-handover-start")).toBeInViewport();
  await capture(page, testInfo, "9-smallest");
  await readInTwoPresses(page);
  await expect(heap(page, "wrong")).toBeVisible({ timeout: 30_000 });
  await capture(page, testInfo, "10-smallest-after");
});
