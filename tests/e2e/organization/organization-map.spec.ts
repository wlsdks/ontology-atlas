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
const TEAM = "organization/units/claims-team";
const titleOf = (slug: string) => FIXTURE_MAP_GRAPH.nodes.find((node) => node.slug === slug)!.title;

type MapFrame = {
  documents: Array<{ slug: string; x: number; y: number; diameterPx: number }>;
  links: Array<{ from: string; to: string; lit: number }>;
  canvas: { left: number; top: number; width: number; height: number };
};
type MapHook = { pointOf(slug: string): { x: number; y: number } | null; isAsleep(): boolean; frame(): MapFrame | null };
const pointOf = (page: Page, slug: string) =>
  page.evaluate((target) => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.pointOf(target) ?? null, slug);
const asleep = (page: Page) =>
  page.evaluate(() => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.isAsleep() ?? false);
const frame = (page: Page) => page.evaluate(() => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.frame() ?? null);

test.describe("organization map", () => {
  test("a folder with documents opens on Map; a press opens the panel, its lines walk the map, and it opens in Organization", async ({ page }) => {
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

    // Every line meeting it is in the panel once: a line leaving it is the answer in its table row,
    // a line arriving is a row under Arrives here, and each selects the document at its other end.
    const lines = FIXTURE_MAP_GRAPH.links.filter((link) => link.from === LEAD || link.to === LEAD);
    await expect(panel.getByTestId("organization-map-connection")).toHaveCount(lines.length);
    await expect(panel.getByTestId("organization-map-arriving").getByTestId("organization-map-connection")).toHaveCount(lines.filter((link) => link.to === LEAD).length);
    // An answer replaced since is counted on its row, not listed.
    const heldBy = panel.locator('[data-testid="organization-map-panel-row"][data-says="held_by"]');
    await expect(heldBy).toContainText("Rui");
    await expect(heldBy).toContainText("1 earlier");
    await expect(heldBy).not.toContainText("Dana");
    await panel.getByTestId("organization-map-panel-table").locator(`[data-testid="organization-map-connection"][data-neighbour="${TEAM}"]`).click();
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText(titleOf(TEAM));
    await expect(page.getByTestId("organization-map-document").filter({ hasText: new RegExp(`^${titleOf(TEAM)},`) })).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // A press on the document nearest the right edge, where the panel opens: the camera glides it
    // and its neighbours clear of the panel, by what the map reports drawing. The layout may line
    // documents with no line up along the right edge, so the nearest may have no neighbour.
    await page.getByTestId("organization-map-canvas").focus();
    await page.keyboard.press("0");
    await expect.poll(() => asleep(page)).toBe(true);
    const fitted = (await frame(page))!;
    const linked = (slug: string) => FIXTURE_MAP_GRAPH.links.filter((link) => link.from === slug || link.to === slug);
    const rightmost = [...fitted.documents].sort((a, b) => b.x - a.x)[0];
    const edge = await pointOf(page, rightmost.slug);
    expect(edge!.x).toBeGreaterThan(1440 - 400);
    await page.mouse.click(edge!.x, edge!.y);
    await expect(panel).toBeVisible();
    await expect.poll(() => asleep(page)).toBe(true);
    const panelLeft = (await panel.boundingBox())!.x;
    const pressedAndNeighbours = new Set([rightmost.slug, ...linked(rightmost.slug).flatMap((link) => [link.from, link.to])]);
    const revealed = (await frame(page))!;
    const shown = revealed.documents.filter((document) => pressedAndNeighbours.has(document.slug));
    expect(shown.map((document) => document.slug).sort()).toEqual([...pressedAndNeighbours].sort());
    for (const document of shown) expect(revealed.canvas.left + document.x + document.diameterPx / 2).toBeLessThan(panelLeft);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // Keyboard only: a document chosen from the list puts the focus on the panel's title, Tab walks
    // the panel's own controls to Open in Organization, and Escape returns to that document's button.
    const leadButton = page.getByTestId("organization-map-document").filter({ hasText: /^Claims team lead,/ });
    await leadButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("organization-map-panel-title")).toBeFocused();
    const openInOrganization = page.getByTestId("organization-map-open-in-organization");
    // Close, one stop per line, Draw relation, Find the way, then the link: no more presses than the panel has controls.
    for (let press = 0; press < lines.length + 4; press += 1) {
      await page.keyboard.press("Tab");
      if (await openInOrganization.evaluate((link) => link === document.activeElement)) break;
    }
    await expect(openInOrganization).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(leadButton).toBeFocused();

    // A fact reads as its name: the `fact:` its file keeps is never shown.
    await page.getByTestId("organization-map-document").filter({ hasText: /^Finance,/ }).focus();
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("term").filter({ hasText: "books closed" })).toHaveText("books closed");
    await expect(panel).not.toContainText("fact:");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // Find: "/", three characters of a title and Enter put that document in view, selected, its panel open.
    // The pointer leaves the map first, so no document under it lights its own lines.
    await page.mouse.move(1, 1);
    await page.getByTestId("organization-map-canvas").focus();
    await page.keyboard.press("/");
    const find = page.getByTestId("organization-map-find");
    await expect(find).toBeFocused();
    await page.keyboard.type("Led");
    await expect(page.getByTestId("organization-map-find-row").first()).toHaveAttribute("data-slug", "organization/systems/ledger");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Ledger");
    await expect(page.getByTestId("organization-map-document").filter({ hasText: /^Ledger,/ })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => asleep(page)).toBe(true);
    const found = (await frame(page))!;
    const ledger = found.documents.find((document) => document.slug === "organization/systems/ledger")!;
    expect(ledger.x).toBeGreaterThan(0);
    expect(ledger.x).toBeLessThan(found.canvas.width);
    expect(ledger.y).toBeGreaterThan(0);
    expect(ledger.y).toBeLessThan(found.canvas.height);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // The way, by keyboard: from Engineer, Find the way to... hands the pick to Find, where Enter picks
    // Finance. The card's documents, read in order along each row, are the lines the map lights.
    await page.keyboard.press("/");
    await page.keyboard.type("Eng");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Engineer");
    await page.getByTestId("organization-map-find-way").focus();
    await page.keyboard.press("Enter");
    await expect(find).toBeFocused();
    await expect(page.getByTestId("organization-map-way-pick-line")).toContainText("Engineer");
    await page.keyboard.type("Fin");
    await page.keyboard.press("Enter");
    const card = page.getByTestId("organization-map-way-card");
    await expect(card).toHaveAttribute("data-kind", "ways");
    await expect(panel).toHaveCount(0);
    const rows = card.getByTestId("organization-map-way-row");
    await expect(rows).toHaveCount(2);
    await expect.poll(() => asleep(page)).toBe(true);
    // Each row from where it starts: the branch names the document it hangs from, then its documents.
    const sequences = await rows.evaluateAll((elements) => elements.map((row) => [...row.querySelectorAll("[data-testid=organization-map-way-branch], [data-testid=organization-map-way-document]")].map((element) => element.getAttribute("data-slug"))));
    expect(sequences[0][0]).toBe("organization/roles/engineer");
    expect(sequences.map((sequence) => sequence.at(-1))).toEqual(["organization/units/finance", "organization/units/finance"]);
    const pair = (a: string, b: string) => [a, b].sort().join(" ");
    const carded = new Set(sequences.flatMap((sequence) => sequence.slice(1).map((slug, index) => pair(sequence[index]!, slug!))));
    const lit = new Set((await frame(page))!.links.filter((link) => link.lit === 1).map((link) => pair(link.from, link.to)));
    expect([...lit].sort()).toEqual([...carded].sort());
    // Escape ends the ways: nothing stays lit.
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect.poll(async () => (await frame(page))!.links.some((link) => link.lit > 0)).toBe(false);

    // Open in Organization arrives on that document; an address naming no document keeps the arrival rule.
    await page.getByTestId("organization-map-document").filter({ hasText: /^Claims team lead,/ }).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("organization-map-open-in-organization").click();
    await page.waitForURL(/\/en\/organization\/\?/);
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Claims team lead", { timeout: 30_000 });
    await page.goto("/en/organization/?view=list");
    const arrival = await page.getByTestId("organization-detail-title").textContent({ timeout: 30_000 });
    // The arrival rule opens another document, so landing on this one above came from the address.
    expect(arrival).not.toBe("Claims team lead");
    await page.goto("/en/organization/?view=list&document=organization/roles/nobody");
    await expect(page.getByTestId("organization-detail-title")).toHaveText(arrival!, { timeout: 30_000 });
  });

  test("a node made from Add and a relation drawn to it as told by a role show in its panel, and Undo takes the relation back", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
    await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
    await mountDesktopVault(page);
    await page.waitForURL(/\/en\/organization-map\/$/);
    await page.goto("/en/organization-map/?e2e=1");
    const map = page.getByTestId("organization-map-page");
    await expect(map).toHaveAttribute("data-organization-map-state", "ready", { timeout: 30_000 });
    const documents = page.getByTestId("organization-map-document");
    await expect(documents).toHaveCount(FIXTURE_MAP_GRAPH.nodes.length);

    // Add in the header: a role by default, a name, Enter; the node is selected with its panel open.
    await page.getByTestId("organization-map-add").click();
    await expect(page.getByTestId("organization-map-add-node-type").and(page.locator('[aria-checked="true"]'))).toHaveAttribute("data-type", "role");
    // The name holds the focus as the form opens, so the first keystroke is the name's.
    await expect(page.getByTestId("organization-map-add-node-title")).toBeFocused();
    await page.keyboard.type("Field engineer");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Field engineer");
    await expect(documents).toHaveCount(FIXTURE_MAP_GRAPH.nodes.length + 1);
    await expect(page.getByTestId("organization-map-add-node")).toHaveCount(0);

    // Draw relation, then press an existing node on the map.
    await page.getByTestId("organization-map-draw-relation").click();
    await expect(page.getByTestId("organization-map-pick-line")).toContainText("Press the node to connect from Field engineer");
    await expect.poll(() => asleep(page)).toBe(true);
    const lead = await pointOf(page, LEAD);
    await page.mouse.click(lead!.x, lead!.y);
    const form = page.getByTestId("organization-map-relation-dialog");
    await expect(form).toBeVisible();
    await expect(page.getByTestId("organization-map-pick-line")).toHaveCount(0);
    await form.getByTestId("organization-map-relation-option").filter({ hasText: "Field engineer reports to Claims team lead" }).click();
    await form.getByTestId("organization-map-relation-basis-said").click();
    await form.getByTestId("organization-map-relation-role-search").fill("claims");
    await form.getByTestId("organization-map-relation-role").filter({ hasText: "Claims team lead" }).click();
    await form.getByTestId("organization-map-relation-sentence").fill("The lead told me the field engineer reports to her.");
    await form.getByTestId("organization-map-relation-save").click();
    await expect(form).toHaveCount(0);
    // Only the last hand write is undoable: the node's toast, and its Undo, leave.
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Relation added" })).toHaveCount(1);
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Field engineer added" })).toHaveCount(0);

    const panel = page.getByTestId("organization-map-panel");
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Field engineer");
    // The new line is a row of the table before the next read names it.
    const row = panel.getByTestId("organization-map-panel-table").locator(`[data-testid="organization-map-connection"][data-neighbour="${LEAD}"]`);
    await expect(row).toHaveCount(1);
    const written = await page.evaluate(() => (window as unknown as { __organization: { handWrites: Array<{ command: string; args: Record<string, unknown> }> } }).__organization.handWrites);
    expect(written.at(-1)).toMatchObject({ command: "organization_add_relation", args: { says: "reports_to", to: LEAD, basis: "said", by: LEAD } });

    // The toast's Undo takes the relation back; its row leaves the panel.
    await page.locator("[data-sonner-toast]").filter({ hasText: "Relation added" }).getByRole("button", { name: "Undo" }).click();
    await expect(row).toHaveCount(0);
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Field engineer");

    // Draw relation by keyboard puts the focus on the first document that can be joined: from a
    // commitment, past the other commitment (two commitments have no relation) to a decision.
    await documents.filter({ hasText: /^Ledger access,/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Ledger access");
    await page.getByTestId("organization-map-draw-relation").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("organization-map-pick-line")).toBeVisible();
    await expect(documents.filter({ hasText: /^Refund threshold,/ })).toBeFocused();
  });
});
