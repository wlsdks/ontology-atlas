import { expect, test, type Page } from "@playwright/test";
import { chooseDesktopFolder, installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { waitForMapStill } from "../settle";
import { READY_AGENT, openMapOnApp } from "../map/open-map-on-app";
import { storefrontSampleFiles } from "../map/storefront-sample-files";
import { openWorkStatus, working, CLAUDE } from "../work-status-bridge";

/** One Escape closes the innermost open layer, and nothing behind it hears the press. */

const BLOCK_FOLDER = "/Users/probe/auth-block";
const CONCEPT = "domain:order";
const MAP_WITH_CONCEPT = `/en/topology/?e2e=1&guides=off&p=${encodeURIComponent(CONCEPT)}`;

const WIKI_PAGE = [
  "---",
  "title: Return policy",
  "created_by: agent:claude",
  "compiled_at: 2026-10-19T11:52:00Z",
  "status: draft",
  "summary: Return policy.",
  "---",
  "## Summary",
  "",
  "Items can be returned within 14 days.",
  "",
].join("\n");

const BLOCK_CONCEPT = "---\nuid: 22222222-2222-4222-8222-222222222222\nslug: capabilities/login\nkind: capability\ntitle: Login\n---\n\n# Login\n";

async function openMap(page: Page, address = MAP_WITH_CONCEPT) {
  await page.setViewportSize({ width: 1512, height: 949 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, address, { waitUntil: "domcontentloaded" });
  await waitForMapStill(page, { what: "camera" });
}

const query = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const focusedTestId = (page: Page) =>
  page.evaluate(() => (document.activeElement === document.body ? "BODY" : ((document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName)));

test("the folder switcher closes alone over the map's chosen concept", async ({ page }) => {
  await openMap(page);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await page.getByTestId("vault-switch-chip").click();
  await expect(page.getByTestId("vault-switch-popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("vault-switch-chip")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("vault-switch-chip")).toBeFocused();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  expect(query(page, "p")).toBe(CONCEPT);
});

test("the folder switcher closes alone over an open wiki page", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  await installDesktopRailRuntime(page, { ...storefrontSampleFiles(), "wiki/returns.md": WIKI_PAGE }, undefined, { replaceFixture: true });
  await openMapOnApp(page, "/en/library/?tab=wiki&guides=off");
  await page.getByTestId("library-wiki-wiki/returns").click();
  const reader = page.getByTestId("library-reading-pane").locator("[data-docs-viewer]");
  await expect(reader).toBeVisible();
  await page.getByTestId("vault-switch-chip").click();
  await expect(page.getByTestId("vault-switch-popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("vault-switch-chip")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("vault-switch-chip")).toBeFocused();
  await expect(reader).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reader).toHaveCount(0);
});

test("the shortcut sheet closes alone over the map's chosen concept", async ({ page }) => {
  await openMap(page);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await page.getByTestId("ontology-map-canvas").focus();
  await page.keyboard.press("?");
  const sheet = page.getByTestId("shortcut-sheet-close");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  expect(query(page, "p")).toBe(CONCEPT);
  await expect(page.getByTestId("ontology-map-canvas")).toBeFocused();
});

test("the import preview in Settings closes alone and holds the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  await installDesktopRailRuntime(page, undefined, undefined, { folders: { [BLOCK_FOLDER]: { "capabilities/login.md": BLOCK_CONCEPT } } });
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.getByTestId("app-settings-trigger").first().click();
  const settings = page.getByTestId("app-settings-popover");
  await expect(settings).toBeVisible();
  await page.getByTestId("app-settings-nav-workspace").click();
  await chooseDesktopFolder(page, BLOCK_FOLDER);
  const opener = page.getByTestId("block-import-open");
  await opener.focus();
  await page.keyboard.press("Enter");
  const preview = page.getByTestId("block-import-dialog");
  await expect(preview).toBeVisible();
  expect.soft(await preview.evaluate((dialog) => dialog.contains(document.activeElement)), "the preview holds the keyboard").toBe(true);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(opener).toBeFocused();
});

test("search closes alone over the project panel", async ({ page }) => {
  await openMap(page, "/en/topology/?e2e=1&guides=off&p=storefront");
  const drawer = page.getByTestId("project-drawer");
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Meta+k");
  const search = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
  await expect(search.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(drawer).toBeVisible();
  expect(query(page, "p")).toBe("storefront");
});

test("full detail closes alone while only a part of the map is shown", async ({ page }) => {
  await openMap(page);
  await page.getByTestId("map-detail-panel-more-menu-trigger").click();
  await page.getByTestId("map-detail-panel-action-realm").click();
  await expect.poll(() => query(page, "realm")).not.toBeNull();
  const realm = query(page, "realm");
  await waitForMapStill(page, { what: "camera" });
  const conceptInside = () => page.evaluate((root) => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!;
    const box = canvas.getBoundingClientRect();
    const found = window.__atlasMap!.nodes()
      .filter((node) => !node.hidden && node.id !== root && node.kind === "capability")
      .map((node) => ({ id: node.id, x: node.x + box.x, y: node.y + box.y }))
      .find((node) => canvas.contains(document.elementFromPoint(node.x, node.y)));
    return found ?? null;
  }, CONCEPT);
  await expect.poll(conceptInside, "a concept inside the part to press").not.toBeNull();
  const inside = await conceptInside();
  await page.mouse.click(inside!.x, inside!.y);
  await expect.poll(() => query(page, "p")).toBe(inside!.id);
  await page.getByTestId("map-detail-panel-open-full-detail").click();
  const detail = page.getByTestId("full-detail");
  await expect(detail).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  expect(query(page, "realm")).toBe(realm);
  expect(query(page, "p")).toBe(inside!.id);
  await expect(page.getByTestId("map-detail-panel-open-full-detail")).toBeFocused();
});

test("the concept sets list closes alone and hands the keyboard back", async ({ page }) => {
  await openMap(page);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  const view = page.getByTestId("topology-view-3d");
  await view.click();
  await page.getByTestId("saved-constellations-open").click();
  const list = page.getByTestId("saved-constellations-list");
  await expect(list).toBeVisible();
  await page.getByTestId("saved-constellations-create").focus();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  expect.soft(await focusedTestId(page), "the keyboard goes back to the View button").toBe("topology-view-3d");
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  expect(query(page, "p")).toBe(CONCEPT);
});

test("What this screen reads hands the keyboard back to its button", async ({ page }) => {
  await openWorkStatus(page, [working("feat/one", CLAUDE)], {}, { view: "worktrees" });
  const opener = page.getByTestId("work-status-reads-open");
  await opener.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByTestId("work-status-session-list-panel");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await panel.evaluate((node) => node.contains(document.activeElement)), "Tab reached a switch in the panel").toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("Edit project info closes alone over the chosen part of the project", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  await installDesktopRailRuntime(page, undefined, READY_AGENT);
  await openMapOnApp(page, "/en/project/fallback/?slug=storefront&guides=off");
  const part = page.getByTestId("project-detail-capability-cell").first();
  await part.click();
  await expect(part).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("project-detail-more").click();
  await page.getByTestId("project-detail-quick-edit").click();
  const edit = page.getByTestId("public-quick-edit-surface");
  await expect(edit).toBeVisible();
  await expect.poll(() => edit.evaluate((panel) => panel.contains(document.activeElement)), { message: "the panel holds the keyboard" }).toBe(true);
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(part).toHaveAttribute("aria-pressed", "true");
});
