import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForMapStill } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";

test.use({ viewport: { width: 1512, height: 900 } });

const chosen = (page: Page) => new URL(page.url()).searchParams.get("p");

async function openMap(page: Page, query = "") {
  await openMapOnApp(page, `/en/topology/?e2e=1&guides=off${query}`);
  await waitForMapStill(page);
}

test("Escape from inside-only leaves nothing chosen when nothing was", async ({ page }) => {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMap(page);
  const at = await page.evaluate(() => {
    const node = window.__atlasMap!.nodes().find(({ id }) => id === "domain:order")!;
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    return { x: canvas.x + node.x, y: canvas.y + node.y };
  });
  await page.mouse.click(at.x, at.y, { button: "right" });
  await page.getByTestId("map-context-menu-realm").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("realm")).toBe("domain:order");
  await page.keyboard.press("Escape");
  await expect.poll(() => new URL(page.url()).searchParams.get("realm")).toBeNull();
  expect(chosen(page)).toBeNull();
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);
});

test("the relation editor leaves the concept list and the top bar where they stand", async ({ page }) => {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true, writable: true });
  await openMap(page, "&p=capability:checkout");
  const list = page.getByTestId("topology-index-panel");
  await expect(list).toBeVisible();
  const bar = page.getByTestId("topology-top-toolbar");
  const before = await bar.boundingBox();
  await page.getByTestId("map-detail-panel-edit-menu-trigger").click();
  await page.getByTestId("map-detail-panel-action-edit").click();
  await expect(page.getByTestId("meaning-editor-panel")).toBeVisible();
  await expect(page.getByTestId("meaning-editor-panel").getByRole("heading", { level: 2 })).toHaveText("Edit relations");
  await waitForMapStill(page);
  await expect(list).toBeVisible();
  expect((await bar.boundingBox())!.x).toBe(before!.x);
});

test("a question waiting on a concept opens on its own row in Needs you", async ({ page }) => {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true, writable: true });
  await page.addInitScript(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke;
    const question = (slug: string, statement: string, name: string) => ({ slug, line: 9, statement, name, domain: "Order" });
    internals.invoke = (command, args = {}) =>
      command === "for_you_rows"
        ? Promise.resolve({ kept: [], questions: [question("capabilities/cart", "How long is a cart kept?", "Cart"), question("capabilities/checkout", "Can a guest buy?", "Checkout")], documents: [] })
        : command === "for_you_row_count" ? Promise.resolve(2) : inner(command, args);
  });
  await openMap(page, "&p=capability:checkout");
  await page.getByTestId("map-detail-panel-judgment-action").click();
  await expect(page).toHaveURL(/\/for-you\/$/);
  await expect(page.locator('[data-row-key][aria-current="true"]')).toContainText("Can a guest buy?");
});
