import { expect, test } from "@playwright/test";
import { ON_A_MAC } from "../browsers-of-each-system";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { waitForBoxStill } from "../settle";

// This computer stands on the rail on a Mac alone.
test.use({ userAgent: ON_A_MAC });

/**
 * The rail is present and has stopped moving.
 *
 * `networkidle` says the network is quiet, not that the shell has decided whether this
 * visitor gets a rail — the decision arrives with the vault state and then the rail
 * animates to its width. Waiting for the box to repeat across frames reads the width the
 * shell settled on; 1.5 s was one machine's guess at when that would be.
 */
async function railSettled(page: import("@playwright/test").Page) {
  const rail = page.locator('[data-testid="app-nav-rail"]');
  await expect(rail).toHaveCount(1, { timeout: 20_000 });
  await waitForBoxStill(rail);
}

async function railState(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const rail = document.querySelector('[data-testid="app-nav-rail"]');
    if (!rail) return { present: false, width: 0, hidden: null as string | null };
    return {
      present: true,
      width: Math.round(rail.getBoundingClientRect().width),
      hidden: rail.getAttribute("data-hidden"),
    };
  });
}

test.describe("left rail of the desktop shell", () => {
  test("`/` in the installed app without a vault shows only first run and hides the rail", async ({ page }) => {
    await installDesktopRailRuntime(page);
    await page.setViewportSize({ width: 1512, height: 949 });
    await page.goto("/ko/?guides=off", { waitUntil: "networkidle" });
    await expect(page.getByTestId("first-run-open")).toBeVisible();
    await railSettled(page);
    await expect(page.getByText("Storefront Services")).toHaveCount(0);
    const rail = await railState(page);
    expect(rail.present, "the rail is not in the DOM").toBe(true);
    expect(
      rail.width,
      "workbench destinations that cannot be reached yet are exposed on the first-run screen without a vault",
    ).toBe(0);
    expect(rail.hidden).toBe("true");
  });

  test("the board of running sessions without a folder keeps the rail of the destinations that need none, its own tile lit", async ({ page }) => {
    await installDesktopRailRuntime(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en/work-status/?guides=off");
    await expect(page.locator("[data-page-title]").first()).toBeVisible({ timeout: 15_000 });
    await railSettled(page);
    const tiles = page.locator('[data-testid^="app-nav-rail-item-"]');
    await expect(tiles).toHaveCount(5);
    const ids = await tiles.evaluateAll((elements) => elements.map((el) => el.getAttribute("data-testid")));
    expect(ids).toEqual(["app-nav-rail-item-library", "app-nav-rail-item-workStatus", "app-nav-rail-item-changes", "app-nav-rail-item-agents", "app-nav-rail-item-thisComputer"]);
    await expect(page.locator('[data-testid^="app-nav-rail-item-"][data-active="true"]')).toHaveAttribute("data-testid", "app-nav-rail-item-workStatus");
  });
});
