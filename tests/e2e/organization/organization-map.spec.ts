import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault, writeDesktopFile } from "../desktop-rail-arrival-harness";
import { clippedText, setTextSize, SMALLEST_WINDOW } from "../page-fit";
import { FIXTURE_MAP_GRAPH, FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";
import { AGENT_RUNTIME } from "./organization-screen-harness";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
/** A folder holding one organization document beyond its template: something to draw on the Map. */
const FOLDER_WITH_DOCUMENTS = {
  "organization/_template.md": TEMPLATE,
  "organization/roles/claims-team-lead.md": "---\ntype: role\ntitle: Claims team lead\n---\n\nLeads the claims team.\n",
};

const LEAD = "organization/roles/claims-team-lead";
const TEAM = "organization/units/claims-team";
const titleOf = (slug: string) => FIXTURE_MAP_GRAPH.nodes.find((node) => node.slug === slug)!.title;

type Box = { left: number; top: number; right: number; bottom: number };
type MapFrame = {
  documents: Array<{ slug: string; x: number; y: number; diameterPx: number; reachPx: number; titled: boolean }>;
  links: Array<{ from: string; to: string; lit: number; faint: boolean; path: number[] }>;
  titles: Array<Box & { slug: string }>;
  clearPx: number;
  canvas: { left: number; top: number; width: number; height: number };
};

/** The distance from a point to a segment, in canvas pixels. */
const segmentDistance = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
};

/**
 * Each drawn line that comes within its clearance of a mark or a title not its own ends', by what
 * the frame reports. A line may still have to cross one of its own ends' titles where no single
 * curve leaves its end clear of it; the router prefers a route that does not.
 */
function linesTooNear(drawn: MapFrame): string[] {
  // Half a pixel for the curve's sampling and rounding.
  const clear = drawn.clearPx - 0.5;
  const near: string[] = [];
  for (const link of drawn.links) {
    const path = link.path;
    for (let index = 2; index < path.length; index += 2) {
      const [ax, ay, bx, by] = [path[index - 2], path[index - 1], path[index], path[index + 1]];
      for (const mark of drawn.documents) {
        if (mark.slug === link.from || mark.slug === link.to) continue;
        if (segmentDistance(mark.x, mark.y, ax, ay, bx, by) < mark.reachPx + clear) near.push(`${link.from} → ${link.to} under ${mark.slug}`);
      }
      for (const title of drawn.titles) {
        if (title.slug === link.from || title.slug === link.to) continue;
        for (let step = 0; step <= 8; step += 1) {
          const x = ax + ((bx - ax) * step) / 8;
          const y = ay + ((by - ay) * step) / 8;
          if (x > title.left - clear && x < title.right + clear && y > title.top - clear && y < title.bottom + clear) {
            near.push(`${link.from} → ${link.to} behind the title of ${title.slug}`);
            break;
          }
        }
      }
    }
  }
  return [...new Set(near)];
}
type MapHook = { pointOf(slug: string): { x: number; y: number } | null; isAsleep(): boolean; frame(): MapFrame | null };
const pointOf = (page: Page, slug: string) =>
  page.evaluate((target) => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.pointOf(target) ?? null, slug);
const asleep = (page: Page) =>
  page.evaluate(() => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.isAsleep() ?? false);
const frame = (page: Page) => page.evaluate(() => (window as unknown as { __organizationMap?: MapHook }).__organizationMap?.frame() ?? null);

test.describe("organization map", () => {
  /** One folder, opened once; each step reopens the Map by its address, and the write comes last. */
  for (const [width, height, textSize] of [[1040, 720, "default"], [1040, 720, "larger"], [1440, 900, "default"], [1440, 900, "larger"]] as const) {
    test(`at ${width}x${height} and ${textSize} text, Add, the zoom tiles and the key stay clear of an open document's panel`, async ({ page }) => {
      await page.addInitScript((size) => window.localStorage.setItem("atlas.appearance.text-size", size), textSize);
      await page.setViewportSize({ width, height });
      await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
      await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
      await mountDesktopVault(page);
      await page.waitForURL(/\/en\/today\/$/);
      await page.goto("/en/organization-map/");
      const panel = page.getByTestId("organization-map-panel");
      const list = page.getByTestId("organization-map-list");
      const add = page.getByTestId("organization-map-add");
      const chip = page.getByTestId("vault-switch-chip");
      const zoom = page.getByTestId("organization-map-zoom");
      const box = async (locator: Locator) => (await locator.boundingBox())!;
      const keyRows = () => page.getByTestId("organization-map-key").locator("li").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect()).map((rect) => [rect.left, rect.right] as const));
      const clear = async () => {
        const panelLeft = (await box(panel)).x;
        const zoomLeft = (await box(zoom)).x;
        expect((await box(zoom)).x + (await box(zoom)).width).toBeLessThanOrEqual(panelLeft);
        expect((await box(add)).y + (await box(add)).height, "Add stands on the title bar, over the panel").toBeLessThanOrEqual((await box(panel)).y);
        for (const [, right] of await keyRows()) expect(right).toBeLessThanOrEqual(zoomLeft);
        expect((await box(chip)).x + (await box(chip)).width).toBeLessThanOrEqual((await box(add)).x);
      };
      await expect(list).toBeVisible();
      await page.getByTestId("organization-map-document").first().press("Enter");
      await expect(panel).toBeVisible();
      expect((await keyRows()).length).toBeGreaterThan(0);
      await clear();
      if (width === 1040) {
        // As on the code map, the list folds for the document, opens again on request, and comes back with the panel closed.
        await expect(list).toHaveCount(0);
        await page.getByTestId("organization-map-show-list").click();
        await expect(page.getByTestId("organization-map-find")).toBeFocused();
        await clear();
      }
      await panel.getByRole("button", { name: "Close" }).click();
      await expect(panel).toHaveCount(0);
      await expect(list).toBeVisible();
    });
  }

  test("the organization Map draws the folder, walks its lines, stays a stage, and takes a node and relation by hand", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
    await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
    await mountDesktopVault(page);
    await page.waitForURL(/\/en\/today\/$/);
    await test.step("a folder with documents draws on Map; a press opens the panel, its lines walk the map, and it opens in Organization", async () => {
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
      // Close, the description, each line and its mark that says it is not so, Draw relation, Find the way, then the link: no more presses than the panel has controls.
      const stops = await panel.locator("button:enabled, a[href], [tabindex='0']").count();
      for (let press = 0; press < stops; press += 1) {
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

      // A document found beside the panel keeps its title and its neighbours' titles out from under it.
      await page.getByTestId("organization-map-unit-row").first().click();
      await expect.poll(() => asleep(page)).toBe(true);
      await page.keyboard.press("/");
      await page.keyboard.type("Refund app");
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Refund approval");
      await expect.poll(() => asleep(page)).toBe(true);
      const approval = "organization/work/refund-approval";
      const beside = (await frame(page))!;
      const coveredFrom = (await panel.boundingBox())!.x - beside.canvas.left;
      const named = new Set([approval, ...FIXTURE_MAP_GRAPH.links.filter((link) => link.from === approval || link.to === approval).flatMap((link) => [link.from, link.to])]);
      const titles = beside.titles.filter((title) => named.has(title.slug));
      expect(titles.map((title) => title.slug)).toContain(approval);
      expect(titles.length).toBeGreaterThan(2);
      expect(titles.filter((title) => title.right > coveredFrom).map((title) => title.slug)).toEqual([]);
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
      // The card docks where it covers neither end of the way, and both ends stay in view.
      const cardBox = (await card.boundingBox())!;
      const stageBox = (await page.getByTestId("organization-map-canvas").boundingBox())!;
      const wayFrame = (await frame(page))!;
      for (const end of ["organization/roles/engineer", "organization/units/finance"]) {
        const at = (await pointOf(page, end))!;
        const reach = wayFrame.documents.find((document) => document.slug === end)?.reachPx ?? 0;
        expect(reach, `${end} is drawn`).toBeGreaterThan(0);
        expect(at.x > stageBox.x && at.x < stageBox.x + stageBox.width && at.y > stageBox.y && at.y < stageBox.y + stageBox.height, `${end} in view`).toBe(true);
        const clear = at.x + reach < cardBox.x || at.x - reach > cardBox.x + cardBox.width || at.y + reach < cardBox.y || at.y - reach > cardBox.y + cardBox.height;
        expect(clear, `the card covers ${end}`).toBe(true);
      }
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
      // The arrival rule opens the folder by its work, so landing on this document above came from the address.
      await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "work", { timeout: 30_000 });
      await page.goto("/en/organization/?view=list&document=organization/roles/nobody");
      await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "work", { timeout: 30_000 });
    });
    await test.step("the Map is a stage under the title bar: Find in the floating list opens a document, a unit in the list brings its hub into view, and at rest no line runs under a mark or behind a title not its own", async () => {
      await page.goto("/en/organization-map/?e2e=1");
      const map = page.getByTestId("organization-map-page");
      await expect(map).toHaveAttribute("data-organization-map-state", "ready", { timeout: 30_000 });
      await page.mouse.move(1, 1);
      await expect.poll(() => asleep(page)).toBe(true);

      // The canvas has the page under the one title bar, and the list floats on it with what the Map is for.
      const list = page.getByTestId("organization-map-list");
      await expect(list.getByTestId("organization-map-purpose")).toBeVisible();
      const canvasBox = (await page.getByTestId("organization-map-canvas").boundingBox())!;
      const bar = (await map.locator("[data-page-header-bar]").boundingBox())!;
      expect(canvasBox.y).toBe(bar.y + bar.height);

      // At rest every line keeps its clearance from every mark and title but its two ends',
      // and a line between two families is faint.
      const rest = (await frame(page))!;
      expect(rest.links.length).toBe(FIXTURE_MAP_GRAPH.links.length);
      expect(linesTooNear(rest)).toEqual([]);
      const familyOf = new Map(FIXTURE_MAP_GRAPH.nodes.map((node) => [node.slug, node.family ?? null]));
      for (const link of rest.links) {
        const crossing = familyOf.get(link.from) === null || familyOf.get(link.from) !== familyOf.get(link.to);
        const differs = FIXTURE_MAP_GRAPH.links.find((each) => each.from === link.from && each.to === link.to)!.differs;
        expect(link.faint, `${link.from} → ${link.to}`).toBe(crossing && !differs);
      }

      // Find in the list: three characters and Enter open the document with its panel.
      const find = list.getByTestId("organization-map-find");
      await find.fill("Led");
      await expect(list.getByTestId("organization-map-find-row").first()).toHaveAttribute("data-slug", "organization/systems/ledger");
      await find.press("Enter");
      await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Ledger");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("organization-map-panel")).toHaveCount(0);

      // Zoomed in on one corner, a unit pressed in the list brings its hub into view beside the list.
      await page.getByTestId("organization-map-canvas").focus();
      for (let press = 0; press < 4; press += 1) await page.keyboard.press("+");
      await expect.poll(() => asleep(page)).toBe(true);
      await list.locator(`[data-testid="organization-map-unit-row"][data-slug="${TEAM}"]`).click();
      await expect.poll(() => asleep(page)).toBe(true);
      const hub = (await pointOf(page, TEAM))!;
      const listBox = (await list.boundingBox())!;
      expect(hub.x).toBeGreaterThan(listBox.x + listBox.width);
      expect(hub.x).toBeLessThan(canvasBox.x + canvasBox.width);
      expect(hub.y).toBeGreaterThan(canvasBox.y);
      expect(hub.y).toBeLessThan(canvasBox.y + canvasBox.height);
    });
    await test.step("a node made from Add and a relation drawn to it as told by a role show in its panel, and Undo takes the relation back", async () => {
      await page.goto("/en/organization-map/?e2e=1");
      const map = page.getByTestId("organization-map-page");
      await expect(map).toHaveAttribute("data-organization-map-state", "ready", { timeout: 30_000 });
      const documents = page.getByTestId("organization-map-document");
      await expect(documents).toHaveCount(FIXTURE_MAP_GRAPH.nodes.length);

      // Add, floating on the stage: a role by default, a name, Enter; the node is selected with its panel open.
      await page.getByTestId("organization-map-add").click();
      await expect(page.getByTestId("organization-map-add-node-type").and(page.locator('[aria-checked="true"]'))).toHaveAttribute("data-type", "role");
      // The name holds the focus as the form opens, so the first keystroke is the name's.
      await expect(page.getByTestId("organization-map-add-node-title")).toBeFocused();
      // Escape closes the form and hands the focus back to Add, which opened it.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("organization-map-add-node")).toHaveCount(0);
      await expect(page.getByTestId("organization-map-add")).toBeFocused();
      await page.getByTestId("organization-map-add").click();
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

      // Draw relation by keyboard puts the caret in Find, where the document to join is typed.
      await documents.filter({ hasText: /^Ledger access,/ }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Ledger access");
      await page.getByTestId("organization-map-draw-relation").focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("organization-map-pick-line")).toBeVisible();
      await expect(page.getByTestId("organization-map-find")).toBeFocused();
      await page.keyboard.type("Refund threshold");
      await expect(page.getByTestId("organization-map-find-row").first()).toContainText("Refund threshold");
      await page.keyboard.press("Enter");
      await expect(form).toContainText("Connect Ledger access and Refund threshold");
    });
  });
});

test("An answer said not to be so leaves the map until Undo", async ({ page }) => {
  await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
  await mountDesktopVault(page);
  await page.goto("/en/organization-map/");
  const work = page.getByTestId("organization-map-document").filter({ hasText: /^Refund approval,/ });
  await expect(work).toHaveCount(1, { timeout: 30_000 });
  await work.focus();
  await page.keyboard.press("Enter");
  const line = page.getByTestId("organization-map-panel-table").locator(`[data-testid="organization-map-connection"][data-neighbour="${LEAD}"]`);
  await expect(line).toHaveCount(1);
  const drawn = () => page.evaluate(() => (window as unknown as { __organization: { mapGraph: { links: unknown[] } } }).__organization.mapGraph.links.length);
  const before = await drawn();
  await page.getByTestId("organization-map-panel-answer").filter({ has: page.locator(`[data-neighbour="${LEAD}"]`) }).getByTestId("organization-map-not-so").click();
  await expect(page.getByTestId("organization-map-not-so-question")).toContainText("1 statement in Refund approval will be marked as ruled out. It stays in the document.");
  await page.getByTestId("organization-map-not-so-confirm").click();
  await expect(line).toHaveCount(0);
  expect(await drawn()).toBe(before - 1);
  await page.getByTestId("organization-map-hand-undo").click();
  await expect(line).toHaveCount(1);
});

test("Flow names each lane whole in the smallest window with larger text", async ({ page }) => {
  await page.setViewportSize(SMALLEST_WINDOW);
  await setTextSize(page, "larger");
  await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
  await mountDesktopVault(page);
  await page.goto("/en/flow/");
  await expect(page.getByTestId("flow-row").first()).toBeVisible({ timeout: 30_000 });
  expect((await clippedText(page)).filter((line) => line.includes("[flow-row]"))).toEqual([]);
});

test("a description being written stays to be copied when its document leaves the folder", async ({ page }) => {
  const words = "Every refund waits for a second look.";
  await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
  await mountDesktopVault(page);
  await page.goto("/en/organization-map/");
  const refund = page.getByTestId("organization-map-document").filter({ hasText: /^Refund approval,/ });
  await expect(refund).toHaveCount(1, { timeout: 30_000 });
  await refund.focus();
  await page.keyboard.press("Enter");
  const field = page.getByTestId("organization-map-panel-description");
  await field.click();
  await field.fill(words);
  await page.evaluate(() => {
    const graph = (window as unknown as { __organization: { mapGraph: { nodes: { title: string }[] } } }).__organization.mapGraph;
    graph.nodes = graph.nodes.filter((node) => node.title !== "Refund approval");
  });
  await writeDesktopFile(page, "sources/later.md", "# Later\n");
  await expect(refund).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("inline-gone")).toBeVisible();
  await expect(field).toHaveValue(words);

  const panel = page.getByTestId("organization-map-panel");
  await expect(panel.getByRole("button", { name: "Draw relation" })).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(field).toHaveValue(words);
  await page.getByRole("button", { name: "Discard my text" }).click();
  await expect(panel).toHaveCount(0);
});

test.describe("a large organization", () => {
  const range = (count: number) => Array.from({ length: count }, (_, at) => at);
  const DIVISIONS = ["Sales", "Claims", "Product", "Systems", "Risk", "Service", "Finance", "People"];
  const unitSlug = (...at: number[]) => `organization/units/u-${at.join("-")}`;
  /** 202 units: eight divisions of four departments of five teams under one company, and one placed nowhere yet, as the crate would pack them. */
  const sheet = {
    above: ["organization/units/company"],
    loose: ["organization/units/new"],
    divisions: DIVISIONS.map((_, d) => ({
      id: unitSlug(d),
      departments: range(4).map((p) => ({ id: unitSlug(d, p), span: 1, teams: range(5).map((each) => ({ id: unitSlug(d, p, each), depth: 0 })) })),
    })),
    packings: [4, 8].map((columns) => ({
      columns,
      divisionLines: range(8).map(() => [{ departments: 4, lines: 6 }]),
      rows: range(32 / columns).map((row) => range(columns / 4).map((at) => [(row * columns) / 4 + at])),
    })),
  };
  const node = (slug: string, title: string, parent: string | null) => ({
    ...structuredClone(FIXTURE_MAP_GRAPH.nodes[0]), slug, title, type: "unit", home: slug, notKnown: [], pastDue: false,
    unit: { parent, subtree: {}, differs: 0, notKnown: 0, pastDue: 0 },
  });
  const held = (slug: string, title: string, type: string, home: string) => ({ ...node(slug, title, null), type, home, unit: undefined });
  const nodes = [
    node("organization/units/company", "Northwind", null),
    ...DIVISIONS.flatMap((name, d) => [
      node(unitSlug(d), `${name} Division`, "organization/units/company"),
      ...range(4).flatMap((p) => [
        node(unitSlug(d, p), `${name} Dept ${p + 1}`, unitSlug(d)),
        ...range(5).map((each) => node(unitSlug(d, p, each), `${name} Team ${p + 1}${each + 1}`, unitSlug(d, p))),
      ]),
    ]),
    node("organization/units/new", "New venture", null),
    held("organization/roles/first", "First head", "role", unitSlug(0, 1, 2)),
    held("organization/roles/second", "Second head", "role", unitSlug(6, 2, 3)),
    held("organization/decisions/limit", "Discount limit", "decision", unitSlug(0, 1, 2)),
  ];
  const link = (to: string) => ({ from: "organization/decisions/limit", says: "decided_by", to, bases: ["said"], differs: true });
  const answer = (title: string, to: string) => ({ answer: title, to, standing: true, retired: null, claims: [{ basis: "said", by: title, when: "2026-11-20", since: null, until: null, ruledOut: null, source: "sources/a.md", quote: `${title} decides.`, quoteChecked: true }], claimIds: [] });
  const overview = {
    ...FIXTURE_OVERVIEW,
    documents: [{
      slug: "organization/decisions/limit", type: "decision", title: "Discount limit", summary: "", openQuestions: [], hasReading: false,
      relations: [{ says: "decided_by", one: true, answers: [answer("First head", "organization/roles/first"), answer("Second head", "organization/roles/second")] }],
    }],
    accountsDiffer: [{ slug: "organization/decisions/limit", says: "decided_by", between: ["said-said"] }],
    pastDue: [],
  };
  const unit = (page: Page, slug: string) => page.locator(`[data-unit="${slug}"]`);

  for (const size of [{ width: 1728, height: 1085 }, SMALLEST_WINDOW]) {
    test(`names every unit with none over another and joins the two teams of a differing decision at ${size.width}`, async ({ page }) => {
      await page.setViewportSize(size);
      await installDesktopRailRuntime(page, FOLDER_WITH_DOCUMENTS, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
      await stubOrganizationBridge(page, overview, { mapGraph: { nodes, links: [link("organization/roles/first"), link("organization/roles/second")], sheet } });
      await mountDesktopVault(page);
      await page.goto("/en/organization-map/");
      await expect(page.locator("[data-unit]")).toHaveCount(202);
      const covered = () => page.evaluate(() => {
        const names = [...document.querySelectorAll("[data-testid=organization-sheet-name]")].map((name) => {
          const text = document.createRange();
          text.selectNodeContents(name);
          const [written, box] = [text.getBoundingClientRect(), name.getBoundingClientRect()];
          return { name: name.textContent, left: box.left, right: Math.min(written.right, box.right), top: written.top, bottom: written.bottom };
        });
        return names.flatMap((a, at) => names.slice(at + 1).filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5).map((b) => `${a.name} over ${b.name}`));
      });
      expect(await covered()).toEqual([]);

      if (size !== SMALLEST_WINDOW) await expect(page.getByTestId("organization-sheet-lists")).toBeVisible();
      else await page.getByTestId("organization-sheet-open-differing").click();
      await page.getByTestId("organization-sheet-row").getByRole("button", { name: /Discount limit/ }).click();
      await expect(page.getByTestId("organization-sheet-line")).toHaveCount(1);
      await expect(unit(page, unitSlug(0, 1, 2))).toHaveAttribute("data-state", "touched");
      await expect(unit(page, unitSlug(6, 2, 3))).toHaveAttribute("data-state", "touched");

      await unit(page, unitSlug(0, 1, 2)).click();
      await expect(page.getByTestId("organization-sheet-holdings")).toContainText("First head ≠ Second head");
      expect(await covered()).toEqual([]);
      await page.keyboard.press("ArrowDown");
      await expect(unit(page, unitSlug(0, 1, 3))).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Sales Team 24");
      await page.keyboard.press("Escape");
      await expect(unit(page, unitSlug(0, 1, 3))).toBeFocused();

      await page.keyboard.press("Enter");
      await page.getByTestId("app-nav-rail-item-flow").click();
      await expect(page.locator("[data-unit]")).toHaveCount(0);
      await page.getByRole("link", { name: "Map", exact: true }).click();
      await expect(page.getByTestId("organization-map-panel-title")).toHaveText("Sales Team 24");
      await expect(page.getByTestId("organization-map-panel-title")).toBeInViewport({ ratio: 1 });
      // The return left the keyboard on the page's heading.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("organization-map-panel-title")).toHaveCount(0);

      // Let go while it still opens: what leaves is out of reach at once, then gone.
      await unit(page, unitSlug(0, 1, 2)).click();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("organization-sheet-line")).toHaveCount(0);
      await expect(page.locator("[data-leaving]")).toHaveCount(0);
      expect(await covered()).toEqual([]);

      await page.getByTestId("organization-map-freely").click();
      await expect(page.getByTestId("organization-map-list")).toBeVisible();
      await page.reload();
      await expect(page.getByTestId("organization-map-list")).toBeVisible();
      await page.getByTestId("organization-map-at-once").click();
      await expect(page.locator("[data-unit]")).toHaveCount(202);
    });
  }
});
