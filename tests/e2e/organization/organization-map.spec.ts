import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { FIXTURE_MAP_GRAPH, FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";
import { AGENT_RUNTIME } from "./organization-screen-harness";

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
/** A folder holding one organization document beyond its template: something to draw, so it opens on Map. */
const FOLDER_WITH_DOCUMENTS = {
  "organization/_template.md": TEMPLATE,
  "organization/roles/claims-team-lead.md": "---\ntype: role\ntitle: Claims team lead\n---\n\nLeads the claims team.\n",
};

const LEAD = "organization/roles/claims-team-lead";

type MapHook = { pointOf(slug: string): { x: number; y: number } | null; isAsleep(): boolean };
const pointOf = (page: Page, slug: string) =>
  page.evaluate((target) => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.pointOf(target) ?? null, slug);
const asleep = (page: Page) =>
  page.evaluate(() => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.isAsleep() ?? false);

test.describe("organization map", () => {
  test("a folder with documents opens on Map; a pressed document opens its panel and Escape lets it go", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
    await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
    await mountDesktopVault(page);
    await page.waitForURL(/\/en\/organization-map\/$/);
    // The inspection hook attaches only under the e2e query; the folder stays open across the load.
    await page.goto("/en/organization-map/?e2e=1");
    const map = page.getByTestId("organization-map-page");
    await expect(map).toHaveAttribute("data-organization-map-state", "ready", { timeout: 30_000 });
    await expect(page.getByTestId("organization-map-document")).toHaveCount(FIXTURE_MAP_GRAPH.nodes.length);
    await expect.poll(() => asleep(page)).toBe(true);

    const point = await pointOf(page, LEAD);
    expect(point).not.toBeNull();
    await page.mouse.click(point!.x, point!.y);
    const panel = page.getByTestId("organization-map-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Claims team lead");
    await expect(page.getByTestId("organization-map-document").filter({ hasText: /^Claims team lead,/ })).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId("organization-map-document").filter({ hasText: /^Claims team lead,/ })).toHaveAttribute("aria-pressed", "false");
  });
});
