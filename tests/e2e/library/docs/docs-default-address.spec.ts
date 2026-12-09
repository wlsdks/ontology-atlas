import { expect, test, type Page, type Route } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../../desktop-rail-arrival-harness";
import { waitForPageSettled } from "../../settle";

function holdRequests(page: Page, matches: (url: URL) => boolean) {
  const held: Route[] = [];
  let holding = true;
  const registered = page.route(matches, (route) => {
    if (holding) held.push(route);
    else void route.continue();
  });
  return {
    registered,
    count: () => held.length,
    release: async () => {
      holding = false;
      for (const route of held.splice(0)) await route.continue();
    },
  };
}

test("a rail press made while the map's Documents view opens still reaches its destination", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "en");
  await page.goto("/en/topology/?guides=off", { waitUntil: "domcontentloaded" });
  await waitForPageSettled(page);

  // Holding every chunk keeps the Documents view loading when the rail is pressed, and holds the
  // destination's own chunk with it, so both arrive together once released.
  const chunks = holdRequests(page, (url) => url.pathname.startsWith("/assets/") && url.pathname.endsWith(".js"));
  await chunks.registered;
  // The Documents door is the last row of the map's View menu.
  await page.getByTestId("topology-view-3d").click();
  await page.getByTestId("map-open-documents").click();
  await expect.poll(chunks.count, { message: "the Documents view was still loading at the rail press" }).toBeGreaterThan(0);

  await page.getByTestId("app-nav-rail-item-automations").click();
  await chunks.release();
  await expect(page.getByTestId("automations")).toBeVisible();
  // The Documents view that finished loading after the press may still name its default document; it
  // must not pull the person back to it.
  await waitForPageSettled(page);
  await expect(page).toHaveURL((url) => url.pathname === "/en/automations/");
  await expect(page.getByTestId("automations")).toBeVisible();
});

test("a document the address could not open is announced once, not again after a view round trip", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "en");
  await page.goto("/en/docs/?guides=off&slug=no-such-document", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("docs-missing-slug-banner")).toBeVisible();
  await expect(page).toHaveURL((url) => (url.searchParams.get("slug") ?? "no-such-document") !== "no-such-document");
  const opened = new URL(page.url()).searchParams.get("slug");

  await page.getByTestId("map-documents-sets").click();
  await expect(page).toHaveURL((url) => url.searchParams.get("ontologyView") === "sets");
  await page.getByTestId("map-documents-concepts").click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("ontologyView") === "documents" && url.searchParams.get("slug") === opened,
  );
  await expect(page.locator('[data-testid="map-documents-panel"] [data-docs-viewer]')).toBeVisible();
  await expect(page.getByTestId("docs-missing-slug-banner")).toHaveCount(0);
});
