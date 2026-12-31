import { expect, test } from "@playwright/test";

import type { FinishedWork } from "../../src/shared/contract/git-history";
import { PAY, expectToFit, installMapCheckBridge, words } from "./automations-map-check-fixture";
import { FIT_LOCALES } from "./locales";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";

/** Merged's last section: the last work that changed code, the files of it, and the way to a question about one. */

const BRANCH = "feat/charge-in-two-steps";
const UNCITED = Array.from({ length: 5 }, (_, at) => `src/ledger/step-${at}.ts`);
const change = (path: string) => [`diff --git a/${path} b/${path}`, "@@ -1,12 +1,40 @@", ...Array.from({ length: 40 }, (_, at) => `+const step${at} = ${at};`)].join("\n");
const patches = Object.fromEntries([PAY.path, ...UNCITED].map((path) => [path, change(path)]));

const work = (branch: string): FinishedWork => ({
  sourceRoot: "/repository", head: "a".repeat(40), base: "b".repeat(40), tip: "c".repeat(40),
  branch, commitsAhead: branch === "main" ? null : 2,
  subject: "feat(billing): charge a card in two steps", message: "feat(billing): charge a card in two steps\n", committedAt: "2026-12-10T09:00:00.000Z",
  files: [PAY.path, ...UNCITED].map((path) => ({ path, lines: { added: 40, removed: 0 } })), filesLeftOut: 0, passedOver: 0,
});

for (const locale of FIT_LOCALES) {
  test(`the last work stands as it was left, with the same file open at the same place, in ${locale}`, async ({ page }) => {
    const t = words(locale, "changeBriefing.lastWork");
    await installMapCheckBridge(page, { branch: BRANCH, lastWork: { work: work(BRANCH), patches } });
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/changes/`);
    await page.getByTestId("changes-tab-merged").click({ timeout: 30_000 });
    await expect(page.getByTestId("last-work-sentence")).toHaveText(t("someCited", { total: 6, cited: 1, uncited: 5 }), { timeout: 30_000 });
    await expectToFit(page, '[data-testid="last-work"]', `the last work in ${locale}`);

    const opened = page.locator(`[data-testid="last-work-file"][data-path="${UNCITED[2]}"]`);
    const toggle = opened.getByRole("button").first();
    await toggle.scrollIntoViewIfNeeded();
    const before = await toggle.boundingBox();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(opened).toContainText("const step0 = 0;");
    expect((await toggle.boundingBox())?.y).toBe(before?.y);

    const main = page.locator("main#main");
    await main.evaluate((element) => element.scrollTo(0, 240));
    await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBe(240);
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(page.getByTestId("last-work")).toHaveCount(0);
    await page.getByTestId("app-nav-rail-item-changes").click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(opened).toContainText("const step0 = 0;");
    await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBe(240);

    await page.locator(`[data-testid="last-work-file"][data-path="${PAY.path}"]`).getByRole("button").first().click();
    await page.getByTestId("last-work-review").click();
    await expect(page.getByTestId("changes-tab-recheck")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("review-asked")).toContainText("Pay an invoice");
  });
}

test("on the default branch a concept is answered as on any other, on a branch of its own", async ({ page }) => {
  const t = words("ko", "changeBriefing.recheck.aside");
  await installMapCheckBridge(page, { branch: "main", lastWork: { work: work("main"), patches } });
  await openFolderFromFirstRun(page, "ko");
  await navigateInApp(page, "/ko/changes/");
  const pane = page.getByTestId("review-question");
  const stillRight = pane.getByTestId("review-still-right");
  await expect(stillRight).toBeVisible({ timeout: 30_000 });
  await expect(pane.getByTestId("recheck-hold")).toHaveCount(0);
  await expect.poll(async () => {
    await stillRight.click().catch(() => undefined);
    return page.getByTestId("review-aside").textContent({ timeout: 1_000 }).catch(() => "");
  }).toContain(t("count", { count: 1 }));
  await expect(page.getByTestId("review-aside").getByRole("link", { name: t("ask") })).toBeVisible();
});
