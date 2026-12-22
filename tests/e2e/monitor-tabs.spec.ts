import { expect, test, type Page } from "@playwright/test";

import { bridgeCalls, failOnConsoleNoise, openMonitorFour } from "./work-status-bridge";

/**
 * Monitor's frame, with the bridge stubbed: four tabs in the address, one selected session on each,
 * and Back. The address's own rules are proven in
 * `src/views/work-status/model/monitor-address.test.ts`, numbers and colours in
 * `src/shared/lib/work-status/signals/session-registry.test.ts`.
 */

const tab = (page: Page, key: string) => page.getByTestId(`monitor-tab-${key}`);
const query = (page: Page) => new URL(page.url()).search;

test.describe("Monitor's tabs", () => {
  failOnConsoleNoise();

  test("pushes a tab and walks back through them, and the rail opens Sessions", async ({ page }) => {
    await openMonitorFour(page, { width: 1440, height: 900 });
    await expect(tab(page, "sessions")).toHaveAttribute("aria-selected", "true");
    await expect(tab(page, "sessions")).toContainText("4");
    expect(query(page)).toBe("");

    for (const key of ["timeline", "resources", "worktrees"]) {
      await tab(page, key).click();
      await expect(tab(page, key)).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tabpanel")).toHaveAttribute("id", `monitor-tabpanel-${key}`);
      expect(query(page)).toBe(`?view=${key}`);
    }
    await page.goBack();
    await expect(tab(page, "resources")).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await page.goBack();
    await expect(tab(page, "sessions")).toHaveAttribute("aria-selected", "true");
    expect(query(page)).toBe("");
    expect((await bridgeCalls(page)).stepsOn).toBe(true);
  });
});
