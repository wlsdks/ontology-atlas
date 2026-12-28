import { expect, test, type Page } from "@playwright/test";
import { seedFirstRunSeen } from "./first-run-seed";

/**
 * Web surface smoke: asks only whether the website still does its own jobs. A browser reads the
 * gateway, reaches the download and learns that every other address belongs to the app. Whether the
 * app-only page is the whole document of an app address, from the first byte, is `gateway/app-address-in-a-browser.spec.ts`.
 */

/**
 * The dev server compiles a route on first entry. When suites run back to back, hydration can finish late
 * and a testid attaches one frame later; waiting for networkidle absorbs that variance.
 */
async function gotoSettled(page: Page, url: string) {
  await seedFirstRunSeen(page);
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

test.describe("web smoke: the gateway offers the app", () => {
  test("the overview leads to the download, never to a map of its own", async ({ page }) => {
    await gotoSettled(page, "/ko/overview/");

    await expect(page.getByTestId("download-gnb")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("overview-hero-others")).toBeVisible();
    await expect(page.getByTestId("ontology-map-canvas")).toHaveCount(0);

    // A computer the app does not run on takes the Download page, which names the MCP server run
    // from source.
    await page.getByTestId("gateway-nav-download").click();
    await expect(page).toHaveURL(/\/ko\/download\/?$/);
    await expect(page.getByTestId("download-other-guide")).toHaveAttribute("href", /\/guide\/connect-agent\/?$/);
  });
});
