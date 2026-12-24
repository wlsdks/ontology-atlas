import { expect, test, type Page } from "@playwright/test";

import { HARNESS_PROJECT_SLUG, HARNESS_SOURCE_ROOT, installHarnessRuntime, installUnboundHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";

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

/** Two folders connected to one project: the record is readable, and the stage cannot choose for the person. */
const TWO_FOLDERS = JSON.stringify({
  contractVersion: 1,
  bindings: [HARNESS_SOURCE_ROOT, `${HARNESS_SOURCE_ROOT}-old`].map((rootPath, at) => ({
    projectSlug: HARNESS_PROJECT_SLUG, sourceId: `src-${at}`, rootPath, kind: "folder", boundAt: "2026-09-10T00:00:00.000Z",
  })),
});

test("two connected folders lead to the panel that offers choosing one", async ({ page }) => {
  await openHarness(page, TWO_FOLDERS);
  const stage = page.getByTestId("harness-unread-stage");
  await expect(stage).toHaveAttribute("data-harness-unread", "no-source", { timeout: 30_000 });
  await stage.getByRole("link").click();
  await expect(page.getByRole("button", { name: "코드 폴더 다시 연결", exact: true })).toBeInViewport({ ratio: 1 });
});

test("a refused connection record leads to the panel that checks the code and writes it again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installHarnessRuntime(page);
  await page.addInitScript(() => {
    const runtime = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = runtime.invoke.bind(runtime);
    runtime.invoke = (command, ...rest) =>
      command === "scan_agent_files" ? Promise.reject("harness-binding-invalid: .: harness-binding-invalid") : inner(command, ...rest);
  });
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
  const stage = page.getByTestId("harness-unread-stage");
  await expect(stage).toHaveAttribute("data-harness-unread", "binding-refused", { timeout: 30_000 });
  await stage.getByRole("link").click();
  await expect(page.getByRole("button", { name: "코드 확인하기", exact: true })).toBeInViewport({ ratio: 1 });
});
