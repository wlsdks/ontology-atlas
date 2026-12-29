import { expect, test, type Page } from "@playwright/test";

import type { Acts } from "../../src/shared/lib/atlas-client/call";

import { MUCH, openCleanUp } from "./computer-clean-up-fixture";
import { bridgeCalls, failOnConsoleNoise } from "./work-status-bridge";

/** Clean up, a view of This computer: one press removes what is merged, then clears the build cache. */

failOnConsoleNoise();

/** Every ask of the two acts, in order. */
const ACTS: readonly (keyof Acts)[] = ["work_status_cleanup", "build_output_clear"];
const sent = async (page: Page) => (await bridgeCalls(page)).invoked
  .filter(({ command }) => (ACTS as readonly string[]).includes(command))
  .map(({ command, args }) => `${command} ${(JSON.parse(args) as { ask: string }).ask}`);

test("one press sends both acts once and in order, the rows become outlines, and the next visit starts anew", async ({ page }) => {
  await openCleanUp(page, MUCH, { branches: ["fix/typo"] });
  const press = page.getByTestId("clean-up-press");
  await expect(press).toHaveText("Clean up 104 GB");
  expect(await sent(page)).toEqual([]);

  await press.click();
  const cleanUp = page.getByTestId("computer-clean-up");
  await expect(cleanUp).toHaveAttribute("data-state", "ended");
  await expect(page.getByTestId("clean-up-says")).toHaveText("105 GB freed");
  const rows = page.getByTestId("clean-up-row");
  await expect(rows).toHaveCount(5);
  await expect(page.locator('[data-testid="clean-up-row"][data-gone]')).toHaveCount(5);
  await expect(page.getByTestId("clean-up-put-back")).toBeFocused();
  const order = await sent(page);
  expect(order).toEqual(["work_status_cleanup offer", "work_status_cleanup press", "build_output_clear offer", "build_output_clear press"]);

  await page.getByRole("tab", { name: "Ports" }).click();
  await expect(cleanUp).toHaveCount(0);
  await page.getByRole("tab", { name: "Clean up" }).click();
  await expect(cleanUp).not.toHaveAttribute("data-state", "ended");
  await expect(page.locator('[data-testid="clean-up-row"][data-gone]')).toHaveCount(0);
  await expect(page.getByTestId("clean-up-put-back")).toBeVisible();
});

for (const [length, samples] of [["long", MUCH], ["short", MUCH.slice(0, 3)]] as const) {
  test(`the rule that clears by itself stands under a ${length} list, is picked, kept and switched off again`, async ({ page }) => {
    await openCleanUp(page, samples);
    const rule = page.getByTestId("monitor-disk-rule");
    const choice = page.getByTestId("monitor-disk-rule-select");
    await expect(rule).toContainText("Auto-clear build cache when space is low");
    await choice.click();
    const list = page.getByTestId("monitor-disk-rule-select-listbox");
    await expect(list).toContainText("without asking");
    await list.getByRole("option", { name: "Below 200 GB" }).click();
    await expect(choice).toHaveText("Below 200 GB");
    const views = page.getByTestId("computer-views").getByRole("tab");
    await views.nth(1).click();
    await expect(rule).toHaveCount(0);
    await views.last().click();
    await expect(rule).toHaveAttribute("data-keeps-free", "gb200");
    await choice.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect(rule).toHaveAttribute("data-keeps-free", "off");
    await expect(choice).toBeFocused();
    const asked = (await bridgeCalls(page)).invoked.filter(({ command }) => command === "build_output_rule_set").map(({ args }) => JSON.parse(args) as { ask: string; input?: { amount: string | null } });
    expect(asked.filter(({ ask }) => ask === "offer").map(({ input }) => input?.amount)).toEqual(["gb200", null]);
  });
}
