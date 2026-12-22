import { expect, test } from "@playwright/test";

import { PAY, expectToFit, installMapCheckBridge, recheckCommits, words } from "./automations-map-check-fixture";
import { installDesktopRailRuntime } from "./desktop-rail-arrival-harness";
import { FIT_LOCALES } from "./locales";
import { storefrontSampleFiles } from "./map/storefront-sample-files";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { setTextSize, SMALLEST_WINDOW } from "./page-fit";

/**
 * Recheck as a person settles it: the stale part reads as one plain line, Still true commits the one
 * `evidence_checked` line, the page says all is settled and points to what was merged, and Undo puts
 * the document's bytes back. Git is the stub's; the write rules are Rust's (`src-tauri/src/git/recheck.rs`).
 */
for (const locale of FIT_LOCALES) {
  test(`Still true settles a part with one line and Undo puts it back, in ${locale}`, async ({ page }) => {
    const t = words(locale, "changeBriefing.recheck");
    const tabs = words(locale, "changeBriefing.tabs");
    await installMapCheckBridge(page);
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    const section = page.getByTestId("recheck-section");
    await expect(section).toHaveAttribute("data-recheck-total", "1", { timeout: 30_000 });
    await expect(page.getByTestId("changes-tab-recheck")).toHaveText(tabs("recheck", { count: 1 }));
    await expect(page.getByTestId("changes-tab-recheck")).toHaveAttribute("aria-selected", "true");

    const row = page.getByTestId("recheck-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Pay an invoice");
    await expect(row).not.toContainText("src/pay.ts");
    await expect(page.getByTestId("recheck-pane-path")).toHaveText(PAY.path);
    await expect(page.getByTestId("recheck-group-title")).toContainText("charge a card in two steps");
    await expectToFit(page, '[data-testid="recheck-section"]', `one part to recheck in ${locale}`);

    const before = await page.evaluate(() => (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles["capabilities/pay.md"]);
    await page.getByTestId("recheck-pane-still-true").click();
    await expect(page.getByTestId("recheck-settled").getByRole("status")).toHaveText(t("settled", { count: 1 }));
    const [press] = await recheckCommits(page);
    expect(press.documents.map((document) => document.path)).toEqual(["capabilities/pay.md"]);
    const added = press.documents[0].after.split("\n").filter((line) => !press.documents[0].before.split("\n").includes(line));
    expect(added).toEqual([`evidence_checked: ${"d".repeat(40)}`]);
    await expect(section.getByRole("heading", { level: 2 })).toHaveText(t("allSettled"));
    await expect(page.getByTestId("recheck-progress")).toContainText(t("progress", { done: 1, total: 1 }));
    await expect(page.getByTestId("recheck-empty")).toHaveCount(0);

    await page.getByTestId("recheck-undo").click();
    await expect(row).toHaveCount(1);
    const after = await page.evaluate(() => (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles["capabilities/pay.md"]);
    expect(after).toBe(before);

    await page.getByTestId("recheck-pane-still-true").click();
    await page.getByRole("button", { name: t("seeMerged") }).click();
    await expect(page.getByTestId("changes-tab-merged")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#changes-tabpanel-merged")).toBeVisible();
  });
}

for (const locale of ["en", "ko"]) {
  test(`a part's reason reads past its first words in the smallest window with larger text, in ${locale}`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, "larger");
    await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    const reasons = page.getByTestId("recheck-row").locator("button > span:nth-child(2)");
    await expect(reasons).not.toHaveCount(0, { timeout: 30_000 });
    // One line held four words of it; a second line takes the rest that fits.
    const lines = await reasons.evaluateAll((spans) => spans.map((span) => {
      const needs = span.scrollHeight > span.clientHeight + 1 || span.scrollWidth > span.clientWidth + 1;
      return { text: span.textContent, enough: !needs || span.clientHeight > 1.5 * Number.parseFloat(getComputedStyle(span).lineHeight) };
    }));
    expect(lines.filter((line) => !line.enough)).toEqual([]);
  });
}

for (const locale of ["en", "ko"]) {
  test(`the chosen part's reason reads whole beside Still true in the smallest window with larger text, in ${locale}`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, "larger");
    await installMapCheckBridge(page);
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    const row = page.getByTestId("recheck-row");
    await expect(row.getByTestId("recheck-still-true")).toBeVisible({ timeout: 30_000 });
    const cut = await row.locator("button > span").evaluateAll((spans) => spans.filter((span) => span.scrollHeight > span.clientHeight + 1 || span.scrollWidth > span.clientWidth + 1).map((span) => span.textContent));
    expect(cut).toEqual([]);
  });
}
