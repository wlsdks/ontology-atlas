import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

import "../atlas-map-probe";
import { installDesktopRailRuntime, lastPlaceWrites } from "../desktop-rail-arrival-harness";
import { keepMapProbe, openMapOnApp, READY_AGENT } from "./open-map-on-app";
import { waitForMapStill } from "../settle";
import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/** One project, six domains whose titles are long enough to collide, eighteen capabilities and one shared element. */
const DOMAINS: readonly (readonly [title: string, capabilities: readonly string[]])[] = [
  ["Accounts", ["Manage customer types", "Manage customers and staff", "Manage own account", "Sign in and manage tokens"]],
  ["Catalogue and Promotions", ["Issue vouchers", "Manage attributes", "Manage channels", "Run promotions", "Run sales"]],
  ["Checkout and Orders", ["Build checkouts", "Cancel orders", "Complete a checkout", "Fulfill orders"]],
  ["Extensions", ["Manage apps", "Notify apps by webhook"]],
  ["Inventory", ["Allocate stock"]],
  ["Payments", ["Process payments", "Request refunds"]],
];
const ELEMENT = "Plugins Manager";
const DEPENDENCIES: Readonly<Record<string, readonly string[]>> = {
  "Cancel orders": ["Allocate stock", "Notify apps by webhook"],
  "Complete a checkout": ["Allocate stock", "Build checkouts", "Process payments", ELEMENT],
  "Fulfill orders": [ELEMENT],
  "Notify apps by webhook": ["Manage apps"],
  "Process payments": [ELEMENT],
  "Request refunds": ["Manage apps", ELEMENT],
};
const USES_ELEMENT = new Set(["Complete a checkout", "Process payments"]);

/**
 * Share of the free canvas, on its fuller axis, that the domain titles' bounding box must span.
 * Measured at these sizes: 0.66 to 0.76 fitted to the folder, 0.36 to 0.56 left at the bundled sample's fit.
 */
const MIN_TITLE_SPAN = 0.6;

const kebab = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const domainSlug = (title: string) => `domains/${kebab(title)}`;
const conceptSlug = (title: string) => (title === ELEMENT ? `elements/${kebab(title)}` : `capabilities/${kebab(title)}`);
const uid = (slug: string) => {
  const hex = createHash("sha256").update(slug).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const list = (slugs: readonly string[]) => `[${slugs.join(", ")}]`;
const note = (slug: string, fields: readonly string[], title: string) =>
  ["---", `uid: ${uid(slug)}`, `slug: ${slug}`, ...fields, `title: ${title}`, "---", "", `# ${title}`, ""].join("\n");

function folder(): Record<string, string> {
  const files: Record<string, string> = {
    "commerce.md": note("commerce", ["kind: project", `domains: ${list(DOMAINS.map(([title]) => domainSlug(title)))}`], "Commerce"),
    "elements/plugins-manager.md": note(conceptSlug(ELEMENT), ["kind: element", "domain: domains/extensions", "path: commerce/plugins/manager.py"], ELEMENT),
  };
  for (const [title, capabilities] of DOMAINS) {
    const extra = title === "Extensions" ? [`elements: ${list([conceptSlug(ELEMENT)])}`] : [];
    files[`${domainSlug(title)}.md`] = note(domainSlug(title), ["kind: domain", `capabilities: ${list(capabilities.map(conceptSlug))}`, ...extra], title);
    for (const capability of capabilities) {
      const fields = [
        "kind: capability",
        `domain: ${domainSlug(title)}`,
        `elements: ${list(USES_ELEMENT.has(capability) ? [conceptSlug(ELEMENT)] : [])}`,
        ...(DEPENDENCIES[capability] ? [`dependencies: ${list(DEPENDENCIES[capability].map(conceptSlug))}`] : []),
      ];
      files[`${conceptSlug(capability)}.md`] = note(conceptSlug(capability), fields, capability);
    }
  }
  return files;
}

const FOLDER = folder();
const CONCEPTS = Object.keys(FOLDER).length;

/** Opens the folder once through the picker, then reopens the map the way a returning person does. */
async function reopenFolder(page: Page): Promise<DialProbe> {
  await installDesktopRailRuntime(page, FOLDER, undefined, { replaceFixture: true });
  await openMapOnApp(page, "/en/topology/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator(`[data-testid="topology-scope-readout"][data-total-concepts="${CONCEPTS}"]`)).toBeVisible();
  await waitForMapStill(page, { what: "camera" });
  await waitForMapStill(page);
  return page.evaluate(() => window.__atlasMap!.dial!() as DialProbe);
}

function overlappingTitles(titles: DialProbe["texts"]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < titles.length; i += 1) {
    for (let j = i + 1; j < titles.length; j += 1) {
      const a = titles[i]!.box;
      const b = titles[j]!.box;
      if (a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY) hits.push(`${titles[i]!.text} × ${titles[j]!.text}`);
    }
  }
  return hits;
}

// 1280x1080 is where 7f27b2857b's misfit showed (1280x800 hides it by
// coincidence); the smallest window and one wide one stand for the rest.
for (const viewport of [{ width: 1280, height: 1080 }, { width: 1280, height: 800 }, { width: 1920, height: 1080 }]) {
  test(`a folder reopened at ${viewport.width}x${viewport.height} opens spread over the free canvas with no domain title over another`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const dial = await reopenFolder(page);
    const titles = dial.texts.filter((t) => t.role === "domain");
    expect(titles.map((t) => t.text).sort(), "every domain draws its title").toEqual(DOMAINS.map(([title]) => title).sort());
    const free = dial.freeRect;
    const across = (Math.max(...titles.map((t) => t.box.maxX)) - Math.min(...titles.map((t) => t.box.minX))) / (free.maxX - free.minX);
    const down = (Math.max(...titles.map((t) => t.box.maxY)) - Math.min(...titles.map((t) => t.box.minY))) / (free.maxY - free.minY);
    const span = Math.max(across, down);
    console.log(`[first-map-fit] ${viewport.width}x${viewport.height} titles span ${across.toFixed(2)} across and ${down.toFixed(2)} down the free canvas`);
    expect(overlappingTitles(titles)).toEqual([]);
    expect(span, "share of the free canvas the domain titles span").toBeGreaterThanOrEqual(MIN_TITLE_SPAN);
  });
}

/** The code that draws the chat panel, which comes after the map's first frame. */
const PANEL_CODE = /\/TalkPiece[^/]*\.(?:tsx|js)/;
const MAP = "/en/topology/?guides=off&e2e=1";

const cameraOf = (page: Page) => page.evaluate(() => {
  const { x, y, scale } = window.__atlasMap!.camera()!;
  return [x, y, scale * 1000].map((value) => Math.round(value));
});
/** Every place the map has been drawn at since its first frame with a concept in it. */
const placesDrawn = (page: Page) => page.evaluate(() => (window as unknown as { __places: number[][] }).__places);
function recordPlaces(): void {
  const places: number[][] = [];
  (window as unknown as { __places: number[][] }).__places = places;
  const frame = () => {
    const map = window.__atlasMap;
    const camera = map?.nodes().some((node) => !node.hidden) ? map.camera() : null;
    const place = camera && [camera.x, camera.y, camera.scale * 1000].map((value) => Math.round(value));
    if (place && String(place) !== String(places.at(-1))) places.push(place);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Holds the panel's code back on every load from now; the returned function lets it come. */
async function holdPanelCode(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(PANEL_CODE, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

const mapStands = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => window.__atlasMap?.nodes().length ?? 0)).toBe(CONCEPTS);
  await waitForMapStill(page);
};
const panel = (page: Page) => page.locator('[data-app-talk] [data-dock-frame="open"] [data-agent-dock-surface]');
async function panelStands(page: Page): Promise<void> {
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
  await waitForMapStill(page);
}

/** The domains whose title the panel covers, and how far Fit would still move the map. */
async function expectFittedBesidePanel(page: Page): Promise<void> {
  const edge = (await panel(page).boundingBox())!.x;
  const covered = await page.evaluate((panelLeft) => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    const { texts } = window.__atlasMap!.dial!() as DialProbe;
    return texts.filter((text) => text.role === "domain" && canvas.left + text.box.maxX > panelLeft).map((text) => text.text);
  }, edge);
  expect(covered, "domains whose title the panel covers").toEqual([]);
  await expectFitMovesNothing(page);
}
async function expectFitMovesNothing(page: Page): Promise<void> {
  const before = await cameraOf(page);
  await page.getByTestId("topology-fit-control").click();
  await waitForMapStill(page);
  expect(await cameraOf(page), "Fit found the map already in place").toEqual(before);
}

test.describe("beside the chat panel, open as on a new computer", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1728, height: 1085 });
    await page.addInitScript(recordPlaces);
  });

  for (const viewport of [{ width: 1728, height: 1085 }, { width: 1920, height: 1050 }]) {
    test(`a map loaded at ${viewport.width}x${viewport.height} stands beside the panel from its first frame, before the panel is drawn`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await installDesktopRailRuntime(page, FOLDER, undefined, { replaceFixture: true });
      const release = await holdPanelCode(page);
      await openMapOnApp(page, MAP);
      await mapStands(page);
      await expect(page.locator("[data-app-talk]")).toHaveCount(0);
      const first = await cameraOf(page);
      release();
      await panelStands(page);
      expect(await placesDrawn(page), "the map was drawn at one place").toEqual([first]);
      await expectFittedBesidePanel(page);
    });
  }

  test("a map the person moved before the panel was drawn, and one reopened where they left it, stay when it comes", async ({ page }) => {
    await installDesktopRailRuntime(page, FOLDER, READY_AGENT, { replaceFixture: true });
    const release = await holdPanelCode(page);
    await openMapOnApp(page, MAP);
    await mapStands(page);
    const fitted = await cameraOf(page);
    await page.keyboard.press("+");
    await expect.poll(() => cameraOf(page)).not.toEqual(fitted);
    await waitForMapStill(page);
    const own = await cameraOf(page);
    release();
    await panelStands(page);
    expect(await cameraOf(page), "moved by the person").toEqual(own);

    await expect.poll(async () => Boolean((await lastPlaceWrites(page)).at(-1)?.record.cameras.flat)).toBe(true);
    await page.goto("/en/?guides=off&e2e=1");
    await mapStands(page);
    await panelStands(page);
    expect(await placesDrawn(page), "reopened where the person left it").toEqual([own]);
  });

  test("a panel hidden before it was drawn gives the map its room back, and one opened later takes it again", async ({ page }) => {
    await installDesktopRailRuntime(page, FOLDER, READY_AGENT, { replaceFixture: true });
    const release = await holdPanelCode(page);
    await openMapOnApp(page, MAP);
    await mapStands(page);
    const beside = await cameraOf(page);
    await page.keyboard.press("ControlOrMeta+j");
    await expect.poll(() => cameraOf(page), { message: "the map kept the hidden panel's room free" }).not.toEqual(beside);
    await waitForMapStill(page);
    await expectFitMovesNothing(page);
    release();
    await expect(page.locator("[data-app-talk]")).toBeAttached();
    await page.keyboard.press("ControlOrMeta+j");
    await panelStands(page);
    await expectFittedBesidePanel(page);
  });

  test("a panel hidden or opened on another screen finds the map fitted to the room it has on the way back", async ({ page }) => {
    await installDesktopRailRuntime(page, FOLDER, undefined, { replaceFixture: true });
    await keepMapProbe(page);
    await openMapOnApp(page, MAP);
    await mapStands(page);
    await panelStands(page);
    const toggleElsewhere = async () => {
      await page.getByTestId("app-nav-rail-item-changes").click();
      await expect(page.getByTestId("ontology-map-canvas")).toHaveCount(0);
      const open = await panel(page).count();
      await page.keyboard.press("ControlOrMeta+j");
      await expect(panel(page)).toHaveCount(open ? 0 : 1);
      await page.getByTestId("app-nav-rail-item-map").click();
      await mapStands(page);
    };
    await toggleElsewhere();
    await expectFitMovesNothing(page);
    await toggleElsewhere();
    await panelStands(page);
    await expectFittedBesidePanel(page);
  });
});
