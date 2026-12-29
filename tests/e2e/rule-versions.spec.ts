import { expect, test, type Page } from "@playwright/test";

import en from "../../messages/en/ruleVersions.json" with { type: "json" };
import type { SavedRules } from "../../src/shared/contract/new-tasks";
import { rulesOnDisk, type RulesOnDisk } from "../helpers/saved-rules-on-disk";
import { fakeOperations } from "./fake-operations";
import { installHarnessRuntime, mountHarnessVault } from "./harness-tab-fixture";
import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { openWorkStatus } from "./work-status-bridge";

/**
 * **Rules saved as versions, over a faked bridge:** saved in Harness, taken for a model, put back, and
 * offered in the window for a new worktree, which looks as it did before to a person who saved none.
 */

const NONE: SavedRules = { versions: [], next: 1, folder: { kind: "new" }, canBeUsedHere: true };

test("saves the rules twice, gives a model the newer one, and puts it back in one press", async ({ page }) => {
  const disk = rulesOnDisk(NONE);
  await installHarnessRuntime(page);
  await fakeOperations(page, disk.fakes);
  await mountHarnessVault(page);
  await page.goto("/en/architecture/?view=context");
  await expect(page.getByTestId("harness-rules-save")).toHaveText("Save rules as v1");
  await expect(page.getByRole("tab", { name: "Rule versions" })).toHaveCount(0);
  await page.getByTestId("harness-rules-save").click();
  await expect(page.getByTestId("harness-rules-same")).toHaveText("Same as rules v1");
  await page.getByRole("tab", { name: "Rule versions" }).click();
  await expect(page.getByText("Only v1 so far. Change a rule and save again.")).toBeVisible();

  disk.rules = { ...disk.rules, folder: { kind: "new" } };
  await page.getByRole("tab", { name: "Context" }).click();
  await page.reload();
  await page.getByTestId("harness-rules-save").click();
  await page.getByRole("tab", { name: "Rule versions" }).click();
  const opus = page.locator('[data-model="opus"]');
  await opus.getByRole("combobox").click();
  await page.getByRole("option", { name: "Rules v2" }).click();
  await opus.getByRole("button", { name: "Back to v1 for Opus" }).click();
  await expect(opus.getByRole("combobox")).toHaveText("Rules v1");
  expect(disk.taken).toEqual([["opus", { kind: "version", number: 2 }], ["opus", { kind: "version", number: 1 }]]);
});

/** The page for a new task, of a repository with one task. */
async function openStart(page: Page, disk: RulesOnDisk | null) {
  const now = Date.now();
  const world = monitorWorld(now, [inAtlas(FIVE[0]!)]);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", locale: "en", width: 1512, height: 949, sessions: world.sessions, tasks: [taskOf(now, inAtlas(FIVE[0]!))] });
  if (disk) {
    await fakeOperations(page, disk.fakes);
    await page.reload();
  }
  await page.getByTestId("work-new").click();
  await page.keyboard.type("Fix the coupon that is applied twice");
  await expect(page.getByTestId("work-box-start")).toBeEnabled();
}

test("offers a model and its rules beside the agent, and nothing new to a person who saved none", async ({ page }) => {
  const disk = rulesOnDisk(NONE);
  await openStart(page, disk);
  await page.getByTestId("new-worktree-agent").click();
  await expect(page.getByTestId("new-worktree-terminal-only")).toBeVisible();
  await expect(page.getByTestId("new-worktree-model")).toHaveCount(0);

  disk.rules = { ...NONE, versions: [2, 1].map((number) => ({ number, savedAtMs: Date.now(), canBeRead: true, usualOf: number === 2 ? ["opus"] : [], answeredFor: [], inUseBy: null })), next: 3 };
  await page.reload();
  await page.getByTestId("work-new").click();
  await page.keyboard.type("Fix the coupon that is applied twice");
  await page.getByTestId("new-worktree-agent").click();
  await expect(page.getByTestId("new-worktree-rules")).toHaveText("My folder's rules");
  await page.getByTestId("new-worktree-model").click();
  await page.getByRole("option", { name: "Opus" }).click();
  await expect(page.getByTestId("new-worktree-rules")).toHaveText("Rules v2");
  await expect(page.getByTestId("new-worktree-rules-note")).toHaveText(en.guards);
  await page.getByTestId("new-worktree-terminal-only").click();
  await expect(page.getByTestId("work-box-text")).toBeFocused();
  await page.getByTestId("new-worktree-agent").click();
  await expect(page.getByTestId("new-worktree-model")).toHaveCount(0);
});
