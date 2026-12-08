import { expect, test } from "@playwright/test";
import en from "../../../messages/en.json" with { type: "json" };
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Regression guard for browser back returning to the previous state during the main
 * journeys.
 *
 * Only public, login-free paths are verified.
 */

test.beforeEach(async ({ page }) => {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "en");
});

test("the map CTA on the app's 404 page reaches the map", async ({ page }) => {
  await page.goto("/en/");
  await page.goto("/en/this-route-really-does-not-exist/");
  // In the app the 404 names a screen, not a page, and offers the open folder's map in place of home.
  await expect(page.getByRole("heading", { level: 1 })).toContainText(en.notFound.appTitle);

  // The map link is a Link (push), so the 404 stays in history; what matters is that the map is
  // reachable from it.
  await Promise.all([
    page.waitForURL((url) => new URL(url.toString()).pathname === "/en/topology/", {
      timeout: 10_000,
    }),
    page.getByRole("link", { name: en.notFound.map }).click(),
  ]);
  expect(new URL(page.url()).pathname).toBe("/en/topology/");
});

test("the 404 back button calls goBack when history exists", async ({ page }) => {
  await page.goto("/en/");
  const firstPath = new URL(page.url()).pathname;
  await page.goto("/en/another-missing-route/");

  // The button calls goBack only when window.history.length > 1.
  await Promise.all([
    page.waitForURL((url) => new URL(url.toString()).pathname === firstPath, {
      timeout: 10_000,
    }),
    page.getByRole("button", { name: en.notFound.previous }).click(),
  ]);
  expect(new URL(page.url()).pathname).toBe(firstPath);
});
