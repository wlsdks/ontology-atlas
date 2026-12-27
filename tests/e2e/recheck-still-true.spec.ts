import { expect, test, type Page } from "@playwright/test";

import { PAY, expectToFit, installMapCheckBridge, recheckCommits, words } from "./automations-map-check-fixture";
import type { FakeOpenFolderWindow } from "./fake-open-folder";
import { fakeOperations } from "./fake-operations";
import { FIT_LOCALES } from "./locales";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { setTextSize, SMALLEST_WINDOW } from "./page-fit";

/**
 * Review as a person answers it: the question stands over the code it is about, Still right commits the one
 * `evidence_checked` line, the page says all is settled and points to what was merged, and Undo puts
 * the document's bytes back. Git is the stub's; the write rules are Rust's (`src-tauri/crates/document-recheck/src/recheck.rs`).
 */
for (const locale of FIT_LOCALES) {
  test(`Still right settles a part with one line and Undo puts it back, in ${locale}`, async ({ page }) => {
    const t = words(locale, "changeBriefing.recheck");
    const review = words(locale, "changeBriefing.review");
    const tabs = words(locale, "changeBriefing.tabs");
    await installMapCheckBridge(page);
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    const section = page.getByTestId("recheck-section");
    await expect(section).toHaveAttribute("data-recheck-total", "1", { timeout: 30_000 });
    await expect(page.getByTestId("changes-tab-recheck")).toHaveText(tabs("recheck", { count: 1 }));
    await expect(page.getByTestId("changes-tab-recheck")).toHaveAttribute("aria-selected", "true");

    const question = page.getByTestId("review-question");
    await expect(page.getByTestId("review-asked")).toHaveText(review("asks", { concept: "Pay an invoice" }));
    await expect(page.getByTestId("review-says")).toHaveText("Charges a card.");
    await expect(question.getByTestId("recheck-commit")).toContainText("charge a card in two steps");
    await expect(question.getByTestId("recheck-changed-path")).toHaveText(PAY.path);
    await expect(question.getByTestId("recheck-lines")).toContainText("reserve();");
    await expectToFit(page, '[data-testid="recheck-section"]', `one question in ${locale}`);

    const before = await page.evaluate(() => (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles["capabilities/pay.md"]);
    await page.getByTestId("review-still-right").click();
    await expect(page.getByTestId("recheck-settled").getByRole("status")).toHaveText(review("answered", { concept: "Pay an invoice" }));
    const [press] = await recheckCommits(page);
    expect(press.documents.map((document) => document.path)).toEqual(["capabilities/pay.md"]);
    const added = press.documents[0].after.split("\n").filter((line) => !press.documents[0].before.split("\n").includes(line));
    expect(added).toEqual([`evidence_checked: ${"d".repeat(40)}`]);
    await expect(section.getByRole("heading", { level: 2 })).toHaveText(t("allSettled"));
    await expect(page.getByTestId("recheck-empty")).toHaveCount(0);

    await page.getByTestId("recheck-undo").click();
    await expect(question).toBeVisible();
    const after = await page.evaluate(() => (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles["capabilities/pay.md"]);
    expect(after).toBe(before);

    await page.getByTestId("review-still-right").click();
    await page.getByRole("button", { name: t("seeMerged") }).click();
    await expect(page.getByTestId("changes-tab-merged")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#changes-tabpanel-merged")).toBeVisible();
  });
}

const CITING = ["---", "kind: capability", "uid: 00000000-0000-4000-8000-000000000001", "title: Pay an invoice", "domain: domains/billing", `path: ${PAY.path}`, "---", "", `Charges a card (\`${PAY.path}:L1-L3\`).`, ""].join("\n");

for (const locale of FIT_LOCALES) {
  test(`the cited lines stand then beside now, and No longer right leads to the correction, in ${locale}`, async ({ page }) => {
    const t = words(locale, "changeBriefing.review");
    await installMapCheckBridge(page, { docs: { "capabilities/pay.md": CITING } });
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    const place = page.getByTestId("review-place");
    await expect(place.locator('[data-side="removed"]')).toContainText("charge();", { timeout: 30_000 });
    await expect(place.locator('[data-side="added"]').first()).toContainText("reserve();");
    await expect(page.getByTestId("review-evidence")).toHaveText(t("evidence.some", { total: 3, changed: 1 }));

    const top = (await place.boundingBox())!.y;
    await page.getByTestId("review-wrong").click();
    await expect(page.getByTestId("review-edit")).toBeVisible();
    await expectToFit(page, '[data-testid="recheck-section"]', `a question answered No in ${locale}`);
    expect((await place.boundingBox())!.y, "the code is still in view while the person chooses").toBeLessThan(top + 160);
    await page.getByTestId("review-ask-agent").click();
    await expect(page).toHaveURL(/\/topology\//);
    // By role: the closed panel of the answers without an agent keeps its own box, which nobody can reach.
    await expect(page.getByRole("textbox", { name: words(locale, "agentTalk")("composerLabel"), exact: true })).toHaveValue(new RegExp(`${PAY.path}:L1-L3`));
    expect(await recheckCommits(page)).toEqual([]);
  });
}

for (const locale of ["en", "ko"]) {
  test(`the question and both answers fit the smallest window with larger text, in ${locale}`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, "larger");
    await installMapCheckBridge(page);
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    await expect(page.getByTestId("review-still-right")).toBeInViewport({ timeout: 30_000 });
    await expect(page.getByTestId("review-wrong")).toBeInViewport();
    await expectToFit(page, '[data-testid="recheck-section"]', `one question in the smallest window in ${locale}`);
  });
}

/** The cited code of a real function, and a repository whose Git has no name to commit with. */
async function installNamelessGit(page: Page) {
  await installMapCheckBridge(page, { docs: { "capabilities/pay.md": CITING } });
  const same = Array.from({ length: 24 }, (_, at) => `   step(${at});\n`).join("");
  const patch = `@@ -1,27 +1,28 @@\n export function pay() {\n${same}-  charge();\n+  reserve();\n+  capture();\n }\n`;
  await fakeOperations(page, {
    cited_code: async ({ documents, withLines }) => documents.map(({ document }) => ({
      document, says: withLines ? "Charges a card." : null, comparedAt: "2026-12-01T09:00:00.000Z",
      places: [{ path: PAY.path, start: 1, end: 27, pathNow: PAY.path, changed: 1, added: 1, patch: withLines ? patch : null, removedBy: null, refused: false }],
    })),
  });
  await page.addInitScript(() => {
    type Invoke = (command: string, ...rest: unknown[]) => Promise<unknown>;
    const native = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
    const { invoke } = native;
    native.invoke = async (command, ...rest) => {
      if (command === "git_identity") return { name: null, email: null, source: null, sourceName: null, draw: true, setTwice: false, mayBeUnsigned: false, settingsElsewhere: null };
      const answer = await invoke(command, ...rest);
      return command === "git_recheck_state" ? { ...(answer as object), hold: { reason: "git", detail: "no name or email for commits" } } : answer;
    };
  });
}

/** Twelve lines of code under their heading: enough to judge a sentence by. */
const READABLE = 280;

for (const size of [{ width: 1440, height: 900 }, SMALLEST_WINDOW]) {
  test(`what opens beside the question never takes the code's height, at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await installNamelessGit(page);
    await openFolderFromFirstRun(page, "ko");
    await navigateInApp(page, "/ko/changes/");
    const code = page.getByTestId("review-code");
    await expect(code.locator('[data-side="removed"]')).toContainText("charge();", { timeout: 30_000 });
    const height = async () => (await code.boundingBox())!.height;
    expect(await height()).toBeGreaterThanOrEqual(READABLE);

    await page.getByTestId("review-still-right").click();
    await expect(page.getByTestId("recheck-name").getByRole("textbox")).toHaveCount(2);
    expect(await height(), "with the Git name asked for").toBeGreaterThanOrEqual(READABLE);
    await page.getByTestId("review-wrong").click();
    await expect(page.getByTestId("review-fix")).toBeVisible();
    expect(await height(), "with both answers open").toBeGreaterThanOrEqual(READABLE);
    await expectToFit(page, '[data-testid="recheck-section"]', `a question with its answers open at ${size.width}`);

    // The page scrolls to all of it, and nothing stands on it.
    await page.getByRole("main").evaluate((main) => main.scrollTo({ top: main.scrollHeight }));
    await expect(code).toBeInViewport({ ratio: 1 });
    const { bottom, next } = await page.getByTestId("review-question").evaluate((question) => ({
      bottom: question.querySelector('[data-testid="review-code"]')!.getBoundingClientRect().bottom,
      next: question.nextElementSibling?.getBoundingClientRect().top ?? Infinity,
    }));
    expect(bottom, "the code ends before what follows the question").toBeLessThanOrEqual(next);
    await code.locator('[data-side="added"]').last().scrollIntoViewIfNeeded();
    await expect(code.locator('[data-side="added"]').last()).toBeInViewport({ ratio: 1 });
  });
}

for (const locale of FIT_LOCALES) {
  test(`a document changed after its review shows its moved code beside the one press that answers both, in ${locale}`, async ({ page }) => {
    const reviewed = ["review_state: confirmed", "reviewed_by: dana", "reviewed_at: 2026-12-01", `reviewed_digest: ${"a".repeat(32)}`];
    const pay = ["---", "kind: capability", "uid: 00000000-0000-4000-8000-000000000001", "title: Pay an invoice", "domain: domains/billing", `path: ${PAY.path}`, ...reviewed, "---", "", "Charges a card.", ""].join("\n");
    await installMapCheckBridge(page, { docs: { "capabilities/pay.md": pay } });
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    const question = page.getByTestId("review-question");
    await expect(question).toHaveAttribute("data-reason", "changed-since-review", { timeout: 30_000 });
    const changes = question.getByTestId("recheck-changes");
    await expect(changes.getByTestId("recheck-changed-path")).toHaveText(PAY.path);
    await expect(question.getByTestId("recheck-commit")).toContainText("charge a card in two steps");
    await expect(changes.getByTestId("recheck-lines")).toContainText("capture();");
    await expectToFit(page, '[data-testid="recheck-section"]', `a changed document with moved code in ${locale}`);

    await question.getByTestId("review-still-right").click();
    const written = () => page.evaluate(() => (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles["capabilities/pay.md"]);
    await expect.poll(written).toMatch(/^reviewed_at: "?\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}"?$/m);
    const text = await written();
    // The app's own watcher reports a write; this stub has none.
    await page.evaluate((content) => (window as unknown as FakeOpenFolderWindow).__fakeOpenFolder.saved({ "capabilities/pay.md": { mtimeMs: Date.now(), content } }, true), text);
    await expect(question).toHaveCount(0);
    expect(await recheckCommits(page)).toEqual([]);

    const restarted = await page.context().newPage();
    await installMapCheckBridge(restarted, { docs: { "capabilities/pay.md": text } });
    await restarted.goto(`/${locale}/changes/`);
    await expect(restarted.getByRole("main")).toContainText("launch", { timeout: 30_000 });
    // With nothing left to review, Review opens on what was merged.
    await expect(restarted.getByTestId("changes-tab-merged")).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    await restarted.getByTestId("changes-tab-recheck").click();
    await expect(restarted.getByTestId("recheck-empty")).toBeVisible({ timeout: 30_000 });
  });
}
