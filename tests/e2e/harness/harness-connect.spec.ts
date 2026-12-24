import { expect, test, type Page } from "@playwright/test";

import { HARNESS_SOURCE_ROOT, installHarnessRuntime, installUnboundHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";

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

const RECORD = ".ontology-atlas/project-sources.json";

async function openHarness(page: Page, record: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installHarnessRuntime(page, { vaultOverrides: { [RECORD]: record } });
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
}

const UNREAD_RECORDS = [
  { what: "damaged", record: "{ not json", says: "손상되어" },
  { what: "a newer Atlas's", record: JSON.stringify({ contractVersion: 2, bindings: [] }), says: "더 새 Atlas" },
];
for (const { what, record, says } of UNREAD_RECORDS) {
  test(`a connection record that is ${what} is said, and its link lands where the reason is read`, async ({ page }) => {
    await openHarness(page, record);
    await expect(page.getByTestId("harness-failed-reason")).toContainText("연결 기록을 읽지 못해서", { timeout: 30_000 });
    await expect(page.getByTestId("harness-retry")).toBeVisible();
    await page.getByTestId("harness-record-reason").click();
    await expect(page.getByTestId("map-project-source-error")).toContainText(says);
    await expect(page.getByTestId("map-project-source-error")).toBeInViewport({ ratio: 1 });
  });
}
