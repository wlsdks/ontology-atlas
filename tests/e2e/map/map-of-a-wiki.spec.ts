import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

const PAGES = { "wiki/plan.md": "---\ntitle: Plan\n---\n\n# Plan\n\nWhat we do this quarter.\n" };

test("a folder with only a wiki opens on its Wiki, and its Map stays where the person presses it or goes back to it", async ({ page }) => {
  await installDesktopRailRuntime(page, PAGES, undefined, { replaceFixture: true });
  await mountDesktopVault(page);
  await expect(page).toHaveURL(/\/en\/library\//);
  const map = page.getByTestId("app-nav-rail-item-map");
  const start = page.getByTestId("map-start");
  for (const _round of [1, 2]) {
    await map.click();
    await expect(start).toBeVisible();
    await expect(page.getByTestId("map-start-first-project")).toBeVisible();
    await expect(page).toHaveURL(/\/en\/topology\//);
    await page.getByTestId("app-nav-rail-item-library").click();
    await expect(page).toHaveURL(/\/en\/library\//);
  }
  await page.goBack();
  await expect(start).toBeVisible();
  await expect(page).toHaveURL(/\/en\/topology\//);
});
