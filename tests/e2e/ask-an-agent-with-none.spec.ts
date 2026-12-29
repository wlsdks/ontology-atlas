import { expect, test, type Page } from "@playwright/test";

import { installMapCheckBridge, words } from "./automations-map-check-fixture";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";

type Stub = {
  __TAURI_INTERNALS__: { invoke: (command: string, ...rest: unknown[]) => Promise<unknown> };
};

/** The stand-in agent, not on this computer. */
async function takeAgentAway(page: Page) {
  await page.addInitScript(() => {
    const stub = window as unknown as Stub;
    const base = stub.__TAURI_INTERNALS__.invoke;
    stub.__TAURI_INTERNALS__.invoke = async (command, ...rest) => {
      const answer = await base(command, ...rest);
      return command === "acp_detect_runtimes" ? (answer as object[]).map((agent) => ({ ...agent, state: "cli-missing" })) : answer;
    };
  });
}

test("Review's correction offers the ways on with no agent, and keeps the words typed for one", async ({ page }) => {
  await installMapCheckBridge(page);
  await takeAgentAway(page);
  await openFolderFromFirstRun(page, "en");
  await navigateInApp(page, "/en/changes/");
  await page.getByTestId("review-wrong").click({ timeout: 30_000 });
  const fix = page.getByTestId("review-fix");
  const box = fix.getByRole("textbox", { name: words("en", "changeBriefing.review")("fix.label") });
  await box.fill("It reserves the amount first.");
  await expect(fix.getByTestId("review-correct")).toHaveCount(0);
  await expect(fix.getByTestId("review-copy")).toBeEnabled();
  await expect(fix.getByTestId("review-edit")).toBeVisible();
  await box.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("review-fix-turn")).toHaveCount(0);

  await fix.getByTestId("review-connect").click();
  await expect(page).toHaveURL(/\/agents\//);
  await navigateInApp(page, "/en/changes/");
  await expect(box).toHaveValue("It reserves the amount first.");
});
