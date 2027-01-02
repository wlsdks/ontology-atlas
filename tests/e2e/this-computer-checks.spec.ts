import { expect, test } from "@playwright/test";

import { BUSY, openChecks, passChecks } from "./computer-checks-fixture";
import { failOnConsoleNoise } from "./work-status-bridge";

/** Whose checks run and who waits, in the built app with made-up sessions. What is worked out of a reading is proven beside its model. */

test.describe("Checks of this computer", () => {
  failOnConsoleNoise();

  test("says who waits, opens one, and moves it up when its turn comes", async ({ page }) => {
    test.slow();
    const { world } = await openChecks(page, { openedAgo: 9 });
    const waiting = page.getByTestId("check-waiting");
    await expect(page.getByTestId("check-running")).toContainText("Cart quantity bug");
    await expect(waiting).toHaveCount(5);
    await expect(waiting.first()).toContainText("41 min");
    await expect(page.getByTestId("checks-calm")).toBeVisible();

    await waiting.first().getByRole("button").press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("check-meanwhile")).toContainText("Cart quantity bug");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("check-facts")).toContainText("pnpm test:run");
    await expect(waiting.nth(1).getByRole("button")).toBeFocused();

    const checks = BUSY.map((check) => (check.to !== null ? check : check.number === 4 ? { ...check, to: -0.3 } : check.number === 2 ? { ...check, turn: { from: 41, came: -0.32 } } : check));
    await passChecks(page, -0.25, -0.6, { ...world, checks });
    await expect(page.getByTestId("check-running")).toContainText("Rebuild the sign-up screens");
    await expect(waiting).toHaveCount(4);
    await expect(page.getByTestId("check-ended").filter({ hasText: "Cart quantity bug" })).toBeVisible();
  });

  test("is led to from the first tab, and cuts nothing on a narrow window", async ({ page }) => {
    await openChecks(page, { openedAgo: 1, tab: "overview", width: 1040, height: 720 });
    await page.getByTestId("computer-queued").click();
    await expect(page.getByTestId("check-waiting")).toHaveCount(5);
    expect(await page.getByTestId("computer-list").evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0);
    // A name without a kind under it stands beside its number.
    const offsets = await page.getByTestId("check-none").evaluateAll((rows) => rows.map((row) => {
      const [tile, name] = [...row.querySelector(".check-columns")!.children].map((part) => part.getBoundingClientRect());
      return Math.abs(tile!.top + tile!.height / 2 - name!.top - name!.height / 2);
    }));
    expect(offsets.length).toBeGreaterThan(0);
    expect(Math.max(...offsets)).toBeLessThan(2);
  });
});
