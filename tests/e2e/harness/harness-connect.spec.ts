import { expect, test } from "@playwright/test";

import { HARNESS_SOURCE_ROOT, installUnboundHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";

/** Connecting the code folder in place: the folder's own repository is offered first, and the page opens on Context. */
test("Harness offers the open folder's own repository and opens Context once it is connected", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installUnboundHarnessRuntime(page);
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
  await expect(page.getByTestId("code-folder-found")).toContainText(HARNESS_SOURCE_ROOT, { timeout: 30_000 });
  await expect(page.getByTestId("code-folder-pick")).toBeVisible();

  await page.getByTestId("code-folder-use").click();
  await expect(page.locator('[data-harness-section="context"]')).toBeVisible();
  await expect(page).toHaveURL(/[?&]view=context\b/);
});
