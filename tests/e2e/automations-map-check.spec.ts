import { expect, test, type Page, type TestInfo } from "@playwright/test";

import {
  BILLING, FROM_CLONE, NIGHTLY, PAY, REFUND, VAULT_ROOT, checkResult, expectToFit, finishedCheck, folderFile, installMapCheckBridge, manyConcepts,
  nextCheck, releaseHeld, words,
} from "./automations-map-check-fixture";
import { FIT_LOCALES } from "./locales";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { waitForPageSettled } from "./settle";

/**
 * The nightly map check as a person meets it: each state's sentence on its row and in Recheck,
 * over the stubbed app. The rules it runs are Rust's (`src-tauri/src/automations/map_check.rs`).
 */

/** Set to a folder to keep a picture of each state at both widths. */
const SHOTS = process.env.MAP_CHECK_SHOTS;

async function shoot(page: Page, locale: string, name: string, { busy = false } = {}) {
  if (!SHOTS) return;
  for (const width of [1440, 1040]) {
    await page.setViewportSize({ width, height: 900 });
    if (!busy) await waitForPageSettled(page);
    await page.screenshot({ path: `${SHOTS}/${name}-${locale}-${width}.png` });
  }
}

async function openAutomations(page: Page, locale: string) {
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/automations/`);
  await page.locator('[data-automations-lane="ontology"][data-automations-state="ready"]').waitFor({ timeout: 30_000 });
}

async function openChanges(page: Page, locale: string) {
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/changes/`);
  await page.getByTestId("recheck-section").waitFor({ timeout: 30_000 });
}

/** The three concepts a partial check names as not compared. */
const LEFT_OUT = ["capabilities/ship", "capabilities/invoice", "domains/support"];
const row = (page: Page, id: string = NIGHTLY.id) => page.getByTestId(`automation-${id}`);
const status = (page: Page) => page.getByTestId("map-check-status").first();
const recheckTotal = (page: Page) => page.getByTestId("recheck-section").getAttribute("data-recheck-total");

/** Presses Run now and waits for the run's own ledger line, so a sentence is never read from the run before. */
async function runNow(page: Page) {
  const lines = async () => ((await folderFile(page, "rounds-ledger.jsonl")) ?? "").split("\n").filter(Boolean).length;
  const before = await lines();
  await row(page).getByTestId("automations-run-now").click();
  await expect.poll(lines).toBe(before + 1);
  await expect(status(page)).toHaveAttribute("data-map-check-now", "scheduled");
}

for (const locale of FIT_LOCALES) {
  test(`each result says only what ran, in ${locale}`, async ({ page }) => {
    test.setTimeout(SHOTS ? 300_000 : 90_000);
    const t = words(locale, "automations.mapCheck");
    const tAutomations = words(locale, "automations");
    await installMapCheckBridge(page, { schedules: [NIGHTLY] });
    await openAutomations(page, locale);
    await expect(status(page)).toHaveText(tAutomations("noRuns"));

    const says = async (state: string, kind: string, lines: string[]) => {
      await expect(status(page), state).toHaveAttribute("data-map-check-outcome", kind);
      expect(await status(page).locator("p").allTextContents(), state).toEqual(lines);
      await expectToFit(page, "main", `${state} in ${locale}`);
      await shoot(page, locale, state);
    };

    await nextCheck(page, { answer: checkResult([]), hold: true });
    await row(page).getByTestId("automations-run-now").click();
    await expect(status(page)).toHaveAttribute("data-map-check-now", "working");
    await expect(status(page)).toHaveText(t("working"));
    await expectToFit(page, "main", `working in ${locale}`);
    await shoot(page, locale, "working");
    await page.getByTestId("automations-run-stage-stop").click();
    await says("stopped", "stopped", [t("stopped")]);

    const findings = [PAY, REFUND];
    await nextCheck(page, { answer: checkResult(findings) });
    await runNow(page);
    await says("done-something-new", "somethingNew", [t("summary", { checked: 84, fresh: 2, listed: 2 })]);
    await runNow(page);
    await says("done-nothing-new", "nothingNew", [t("nothingNew", { checked: 84, listed: 2 })]);
    await nextCheck(page, { answer: checkResult([...findings, BILLING], { branch: "release", compared: 81, notDated: 3, leftOut: LEFT_OUT, partlyListed: true, hasCode: false }) });
    await runNow(page);
    await says("partial", "somethingNew", [t("summary", { checked: 81, fresh: 1, listed: 3 }), t("notDated", { count: 3 }), t("partlyListed"), t("noCode"), t("otherBranch", { branch: "main" })]);

    for (const [state, next, kind, line] of [
      ["over-time", { answer: checkResult([], { outcome: "overTime" }) }, "overTime", t("overTime", { minutes: 5 })],
      ["failed-folder", { failure: "map-check-folder-unreadable" }, "failedFolder", t("failed.folder")],
      ["failed-git", { failure: "map-check-git-failed" }, "failedGit", t("failed.git", { hasDetail: "no", detail: "" })],
      ["failed-record", { answer: checkResult(findings), refuseResult: true }, "failedRecord", t("failed.record", { file: ".ontology-atlas/map-check-result.json" })],
      ["no-git", { answer: checkResult([], { outcome: "noGit", branch: null, concepts: 0, compared: 0 }) }, "noGit", t("noGit")],
      ["nothing-compared", { answer: checkResult([], { compared: 0, notDated: 84 }) }, "nothingCompared", t("nothingCompared")],
      ["nothing-found", { answer: checkResult([]) }, "nothingFound", t("nothingFound", { checked: 84 })],
    ] as const) {
      await nextCheck(page, next);
      await runNow(page);
      await says(state, kind, [line]);
    }

    await nextCheck(page, { answer: checkResult(findings, { totalFindings: 6_200 }) });
    await runNow(page);
    await says("too-many", "nothingNew", [t("manyFound", { checked: 84, listed: 6_200 }), t("tooMany", { limit: 5_000 })]);
    await nextCheck(page, { answer: checkResult(findings, { branch: "release" }) });
    await runNow(page);
    await says("new-unknown", "nothingNew", [t("newUnknown", { checked: 84, listed: 2 })]);
  });

  test(`To recheck lists what the last check found and says what it left out, in ${locale}`, async ({ page }) => {
    const t = words(locale, "changeBriefing.recheck");
    const check = finishedCheck([PAY, REFUND, BILLING], [REFUND.path], { compared: 81, notDated: 3, leftOut: LEFT_OUT, partlyListed: true });
    await installMapCheckBridge(page, { schedules: [NIGHTLY], result: JSON.stringify(check) });
    await openChanges(page, locale);
    const section = page.getByTestId("recheck-map-check");
    await expect(section).toHaveAttribute("data-state", "ready");
    await expect(section).toContainText(t("checkPartial", { count: 3 }));
    await expect(section).toContainText(t("checkPartlyListed"));
    await expect(section).toContainText(t("namesGoneHeader", { count: 1 }));
    await expect(section).toContainText(t("areaBehind", { days: 19 }));
    await expect(section.getByText(t("newSinceCheck"))).toHaveCount(1);
    await expect(page.getByTestId("recheck-section").getByRole("heading", { level: 2 }).first()).toHaveText(t("lede", { count: 1 }));
    expect(await recheckTotal(page)).toBe("1");
    await expectToFit(page, '[data-testid="recheck-section"]', `to recheck in ${locale}`);
    await shoot(page, locale, "to-recheck");

    await navigateInApp(page, `/${locale}/automations/`);
    await row(page).waitFor();
    await nextCheck(page, { answer: checkResult([PAY, REFUND, BILLING]) });
    await runNow(page);
    await expect(status(page).locator("p").first()).toHaveText(words(locale, "automations.mapCheck")("nothingNew", { checked: 84, listed: 3 }));
  });

  test(`To recheck offers the nightly check, and the blocks save it allowed here, in ${locale}`, async ({ page }) => {
    const t = words(locale, "changeBriefing.recheck");
    await installMapCheckBridge(page);
    await openChanges(page, locale);
    const section = page.getByTestId("recheck-map-check");
    await expect(section).toContainText(t("checkNone"));
    await expectToFit(page, '[data-testid="recheck-section"]', `no check in ${locale}`);
    await shoot(page, locale, "to-recheck-none");
    await section.getByRole("link", { name: t("scheduleCheck") }).focus();
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("automation-block-do")).toHaveAttribute("data-block", "checkMap");
    await expect(page.getByTestId("automation-preview")).toContainText("03:00");
    await expectToFit(page, "main", `the blocks in ${locale}`);
    await shoot(page, locale, "builder");
    await page.getByTestId("automation-save").click();
    await expect.poll(() => folderFile(page, "map-check-schedule.json")).toContain('"kind": "mapCheck"');
    await expect(status(page)).toHaveText(words(locale, "automations")("noRuns"));
    await expect(page.getByTestId("automation-allow-here-button"), "saving allows it on this computer").toHaveCount(0);
    expect(await folderFile(page, "rounds.json") ?? "", "an older build is never given a kind it cannot read").not.toContain("mapCheck");
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toContain(VAULT_ROOT);
    await expect(page).not.toHaveURL(/start=/);
  });

  test(`waiting, off and paused keep their row, in ${locale}`, async ({ page }) => {
    const t = words(locale, "automations");
    await page.clock.install({ time: new Date("2026-12-17T04:00:00") });
    await installMapCheckBridge(page, { schedules: [{ ...NIGHTLY, nextDueAt: new Date("2026-12-17T03:00:00").toISOString() }, FROM_CLONE], computerFree: false });
    await openAutomations(page, locale);
    await page.clock.runFor(61_000);
    await expect(status(page)).toHaveText(t("mapCheck.waiting"));
    await expect(row(page).getByTestId("automations-run-now")).toBeEnabled();
    await expect(row(page, FROM_CLONE.id)).toContainText(t("allowHere.state"));
    await expect(page.getByTestId("automation-allow-here-line")).toContainText(t("allowHere.wholeFolder"));
    await expectToFit(page, "main", `waiting and off in ${locale}`);
    await shoot(page, locale, "waiting-and-off");
    await row(page).getByTestId("automations-row-menu").click();
    await page.getByRole("menuitem", { name: t("pause") }).click();
    await expect(row(page)).toContainText(t("state.paused"));
    await expect(status(page)).toHaveText(t("noRuns"));
    await expectToFit(page, "main", `paused in ${locale}`);
    await shoot(page, locale, "paused");
  });
}

for (const locale of FIT_LOCALES) {
  test(`the rail rings for what is new and stays still for nothing new, in ${locale}`, async ({ page }) => {
    const t = words(locale, "workCard.scheduled");
    const badge = page.getByTestId("app-nav-rail-badge-automations");
    await installMapCheckBridge(page, { schedules: [NIGHTLY] });
    const finishElsewhere = async (findings: (typeof PAY)[]) => {
      await nextCheck(page, { answer: checkResult(findings), hold: true });
      await row(page).getByTestId("automations-run-now").click();
      await expect(status(page)).toHaveAttribute("data-map-check-now", "working");
      await navigateInApp(page, `/${locale}/changes/`);
      await page.getByTestId("recheck-section").waitFor();
      await releaseHeld(page);
    };
    await openAutomations(page, locale);
    await finishElsewhere([PAY, REFUND]);
    await expect(page.getByTestId("work-run-title")).toHaveText(t("mapCheckTitle", { count: 2 }));
    await expect(page.getByTestId("work-run-detail")).toHaveText(t("mapCheckBody", { name: NIGHTLY.name, checked: 84 }));
    await expect(badge).toHaveCount(1);
    await shoot(page, locale, "rail-card");
    await page.getByTestId("work-run-open-run").click();
    await expect(badge).toHaveCount(0);
    await finishElsewhere([PAY, REFUND]);
    await expect(page.getByTestId("work-run-card")).toHaveCount(0);
    await expect(badge).toHaveCount(0);
  });
}

test("a check being read, one that cannot be read, and a folder outside Git never read as nothing due", async ({ page }) => {
  const t = words("en", "changeBriefing.recheck");
  await installMapCheckBridge(page, { schedules: [NIGHTLY], result: "{ damaged" });
  await openFolderFromFirstRun(page, "en");
  await nextCheck(page, { holdResult: true });
  await navigateInApp(page, "/en/changes/");
  const section = page.getByTestId("recheck-map-check");
  await expect(section).toContainText(t("checkReading"));
  await expect(page.getByTestId("recheck-empty")).toHaveCount(0);
  await shoot(page, "en", "to-recheck-reading", { busy: true });
  await releaseHeld(page);
  await expect(section).toContainText(t("checkFailed"));
  await expect(page.getByTestId("recheck-empty")).toHaveCount(0);
  await shoot(page, "en", "to-recheck-failed");
  await section.getByRole("link", { name: t("openAutomations") }).click();
  await expect(row(page)).toBeVisible();
});

test("outside Git Recheck offers no check that could compare nothing", async ({ page }) => {
  await installMapCheckBridge(page, { inGit: false });
  await openFolderFromFirstRun(page, "en");
  await navigateInApp(page, "/en/changes/");
  // With nothing listed the page opens on Merged; Recheck is one tab over.
  await page.getByTestId("changes-tab-recheck").click();
  await page.getByTestId("recheck-section").waitFor();
  await expect(page.getByTestId("recheck-map-check")).toHaveCount(0);
  await shoot(page, "en", "to-recheck-no-git");
});

const PAGE_ROWS = 40;

test("5,000 findings open Recheck as one page of rows", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(180_000);
  const { docs, findings } = manyConcepts(5_000);
  // Recheck's own count is the one concept whose code its Git walk finds changed; the check's findings list below it.
  await installMapCheckBridge(page, { schedules: [NIGHTLY], docs, result: JSON.stringify(finishedCheck(findings, [], { concepts: 5_000, compared: 5_000 })) });
  await openFolderFromFirstRun(page, "en");
  await waitForPageSettled(page);
  await page.evaluate(() => {
    const target = window as unknown as { __longTasks: number[] };
    target.__longTasks = [];
    new PerformanceObserver((list) => target.__longTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: "longtask" });
  });
  const opened = await page.evaluate(() => performance.now());
  await navigateInApp(page, "/en/changes/");
  const rows = page.getByTestId("recheck-map-check").getByTestId("recheck-row");
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });
  const openingMs = (await page.evaluate(() => performance.now())) - opened;
  await waitForPageSettled(page);
  await expect(rows).toHaveCount(PAGE_ROWS);
  expect(await recheckTotal(page)).toBe("1");
  await page.getByTestId("recheck-show-more").click();
  await expect(rows).toHaveCount(PAGE_ROWS * 2);
  await expect(rows.nth(PAGE_ROWS).getByRole("link").first()).toBeFocused();
  const longest = await page.evaluate(() => Math.max(0, ...(window as unknown as { __longTasks: number[] }).__longTasks));
  testInfo.annotations.push({ type: "measured", description: `opening ${Math.round(openingMs)} ms, longest task ${Math.round(longest)} ms` });
  console.log(`5,000 findings: opening ${Math.round(openingMs)} ms, longest task ${Math.round(longest)} ms`);
  await shoot(page, "en", "to-recheck-5000");
});
