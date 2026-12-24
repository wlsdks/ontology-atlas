import { expect, test, type Page } from "@playwright/test";

import { MODEL_VIEW } from "../../../src/shared/lib/open-vault/view-layout/map-wire";
import "../atlas-map-probe";
import {
  chooseDesktopFolder,
  DESKTOP_VAULT_ROOT,
  FLAT_LAYOUTS,
  holdDesktopReads,
  installDesktopRailRuntime,
  refuseDesktopLayouts,
  releaseDesktopReads,
  writeDesktopFile,
} from "../desktop-rail-arrival-harness";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * Flat, the hex board and the tree are arranged by the app's Rust layout (`open_vault_layout`,
 * answered here by the faked runtime with the same Rust code). A layout that gives no picture keeps the map last drawn
 * and offers Arrange again; a save never restarts a running layout, and only the newest graph is drawn.
 */

const DOMAINS = ["orders", "catalog", "billing"];

function vault(domains: readonly string[] = DOMAINS): Record<string, string> {
  const files: Record<string, string> = {};
  const body = (title: string) => `\n# ${title}\n\n${title} keeps one part of the shop.\n`;
  files["shop.md"] = `---\nkind: project\ntitle: Shop\nslug: shop\ndomains: [${domains.map((d) => `domains/${d}`).join(", ")}]\n---\n${body("Shop")}`;
  for (const domain of domains) {
    const capabilities = [1, 2].map((n) => `capabilities/${domain}-${n}`);
    files[`domains/${domain}.md`] = `---\nkind: domain\ntitle: ${domain}\ncapabilities: [${capabilities.join(", ")}]\n---\n${body(domain)}`;
    for (const capability of capabilities) {
      files[`${capability}.md`] = `---\nkind: capability\ntitle: ${capability.slice("capabilities/".length)}\ndomain: domains/${domain}\n---\n${body(capability)}`;
    }
  }
  return files;
}

/** A capability written into the open folder, as an editor beside the app would. */
async function addCapability(page: Page, name: string): Promise<string> {
  await writeDesktopFile(page, `capabilities/${name}.md`, `---\nkind: capability\ntitle: ${name}\ndomain: domains/orders\n---\n\n# ${name}\n`);
  return name;
}

/** Counts every world the map swaps in (`world-swap.ts` marks each `layoutDrawn`). */
async function countDraws(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counted = window as unknown as { __layoutDraws: number };
    counted.__layoutDraws = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.name === "layoutDrawn") counted.__layoutDraws += 1;
    }).observe({ type: "mark" });
  });
}

const draws = (page: Page) => page.evaluate(() => (window as unknown as { __layoutDraws: number }).__layoutDraws);
/** The layouts asked; the model a layout is made from is none. */
const layoutsAsked = (page: Page) =>
  page.evaluate((model) => (window as unknown as { __nativeCalls: { command: string; view?: number }[] }).__nativeCalls.filter((call) => call.command === "open_vault_layout" && call.view !== model).length, MODEL_VIEW);
/** The INDEX counts, which a save changes as soon as the page has taken it in. */
const census = (page: Page) => page.getByTestId("topology-index-census").innerText();
/** Enough frames for a build that asks at once to have asked. */
const buildFrames = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => {
    let left = 60;
    const step = () => (left-- > 0 ? requestAnimationFrame(step) : resolve());
    step();
  }));
/** The concepts the map draws, by the end of their id. */
const drawnNames = (page: Page) =>
  page.evaluate(() => (window.__atlasMap?.nodes() ?? []).filter((n) => n.kind === "capability").map((n) => n.id.replace(/^.*[:/]/, "")).sort());

const FIRST_CAPABILITIES = DOMAINS.flatMap((d) => [`${d}-1`, `${d}-2`]).sort();

/** The map canvas's backing width and centre pixel, read through a copy so the read never gives the canvas a context. */
const canvasCentre = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="ontology-map-canvas"]');
    if (!canvas) return null;
    const copy = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    copy.drawImage(canvas, Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1, 0, 0, 1, 1);
    return { width: canvas.width, rgba: [...copy.getImageData(0, 0, 1, 1).data] };
  });

/** The centre pixel once the canvas's backing width has left `width`: a resize restarts the bitmap. */
const centreAfterResize = (page: Page, width: number) =>
  canvasCentre(page).then((centre) => (centre && centre.width !== width ? centre.rgba : "not resized yet"));

/** The map's ground, `--map-canvas-bg-near`, as one canvas pixel. */
const mapGround = (page: Page) =>
  page.evaluate(() => {
    const copy = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    copy.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--map-canvas-bg-near").trim();
    copy.fillRect(0, 0, 1, 1);
    return [...copy.getImageData(0, 0, 1, 1).data];
  });

const OPAQUE_BLACK = [0, 0, 0, 255];

async function openShop(page: Page): Promise<void> {
  await countDraws(page);
  await installDesktopRailRuntime(page, vault(), undefined, { replaceFixture: true, writable: true });
  await page.goto("/en/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
}

async function openShopAndWaitForMap(page: Page): Promise<void> {
  await openShop(page);
  await page.getByTestId("first-run-open").click();
  await expect.poll(() => drawnNames(page), { timeout: 60_000 }).toEqual(FIRST_CAPABILITIES);
}

test.use({ viewport: { width: 1512, height: 982 } });

test("a layout that gives no picture keeps the last map with its notice, and Arrange again draws the new one", async ({ page }) => {
  await openShopAndWaitForMap(page);
  const notice = page.getByTestId("map-arrange-failed");
  await expect(notice).toHaveCount(0);

  await refuseDesktopLayouts(page, "layout-failed");
  const added = await addCapability(page, "refunds");
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toHaveAttribute("data-code", "layout-failed");
  await expect(notice).toContainText("The map could not be arranged. Your files are unchanged.");
  expect(await drawnNames(page), "the map last drawn stays").toEqual(FIRST_CAPABILITIES);

  await refuseDesktopLayouts(page, null);
  await page.getByTestId("map-arrange-again").click();
  await expect.poll(() => drawnNames(page)).toEqual([...FIRST_CAPABILITIES, added].sort());
  await expect(notice).toHaveCount(0);
});

test("a save while a layout runs restarts nothing: the layout ends and the newest graph is drawn once", async ({ page }) => {
  await openShopAndWaitForMap(page);
  await holdDesktopReads(page, [FLAT_LAYOUTS]);
  const asked = await layoutsAsked(page);
  const drawn = await draws(page);

  const first = await addCapability(page, "refunds");
  await expect.poll(() => layoutsAsked(page), "the first change asks its layout").toBeGreaterThan(asked);
  const askedForFirst = await layoutsAsked(page);
  const counts = await census(page);
  const second = await addCapability(page, "returns");
  await expect.poll(() => census(page), "the page has taken the second change in").not.toBe(counts);
  await buildFrames(page);
  expect(await layoutsAsked(page), "the second change waits for the running layout").toBe(askedForFirst);
  expect(await draws(page), "nothing is drawn while the layouts are held").toBe(drawn);

  await releaseDesktopReads(page);
  await expect.poll(() => drawnNames(page)).toEqual([...FIRST_CAPABILITIES, first, second].sort());
  expect(await draws(page), "one draw, of the newest graph").toBe(drawn + 1);
  expect(await layoutsAsked(page), "both changes cost one layout more").toBe(askedForFirst + 1);
  await expect(page.getByTestId("map-arrange-failed"), "an outdated layout says nothing").toHaveCount(0);
});

test("a change that arrives while the first layout is asked ends in one draw on the newest graph", async ({ page }) => {
  await openShop(page);
  await holdDesktopReads(page, [FLAT_LAYOUTS]);
  await page.getByTestId("first-run-open").click();
  await expect.poll(() => layoutsAsked(page), { message: "the first map asks its layout", timeout: 60_000 }).toBeGreaterThan(0);
  const askedFirst = await layoutsAsked(page);
  const drawn = await draws(page);
  expect(await drawnNames(page), "no capability is drawn before its layout").toEqual([]);

  const counts = await census(page);
  const added = await addCapability(page, "refunds");
  await expect.poll(() => census(page), "the page has taken the change in").not.toBe(counts);
  await buildFrames(page);
  expect(await layoutsAsked(page), "the change waits for the first layout").toBe(askedFirst);
  await releaseDesktopReads(page);
  await expect.poll(() => drawnNames(page)).toEqual([...FIRST_CAPABILITIES, added].sort());
  expect(await draws(page), "one draw, of the newest graph").toBe(drawn + 1);
});

test("a map with no layout drawn yet shows its ground, never black, while asked, resized and refused", async ({ page }) => {
  await openShop(page);
  await holdDesktopReads(page, [FLAT_LAYOUTS]);
  await page.getByTestId("first-run-open").click();
  await expect.poll(() => layoutsAsked(page), { message: "the first map asks its layout", timeout: 60_000 }).toBeGreaterThan(0);
  const ground = await mapGround(page);
  expect(ground, "the map's ground is a colour, not black").not.toEqual(OPAQUE_BLACK);
  await expect.poll(async () => (await canvasCentre(page))?.rgba, "the canvas shows the ground while the layout is asked").toEqual(ground);

  const askedWidth = (await canvasCentre(page))!.width;
  await page.setViewportSize({ width: 1280, height: 860 });
  await expect.poll(() => centreAfterResize(page, askedWidth), "a resize while the layout is asked keeps the ground").toEqual(ground);

  await refuseDesktopLayouts(page, "layout-failed");
  await releaseDesktopReads(page);
  await expect(page.getByTestId("map-arrange-failed"), "the refused first layout shows its notice").toBeVisible({ timeout: 30_000 });
  const refusedWidth = (await canvasCentre(page))!.width;
  await page.setViewportSize({ width: 1512, height: 982 });
  await expect.poll(() => centreAfterResize(page, refusedWidth), "a resize under the notice keeps the ground").toEqual(ground);
});

test("a first layout refused on the way back from Library hands the map its notice, not the wait, and asks no more", async ({ page }) => {
  await openShop(page);
  // Refused from the start, so no settled reply of this folder is kept to answer the map at once.
  await refuseDesktopLayouts(page, "layout-failed");
  await page.getByTestId("first-run-open").click();
  const notice = page.getByTestId("map-arrange-failed");
  await expect(notice, "the first open shows the notice").toBeVisible({ timeout: 60_000 });

  await page.getByTestId("app-nav-rail-item-library").click();
  await expect(notice, "Library shows no map").toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-map").click();

  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toHaveAttribute("data-code", "layout-failed");
  await expect(page.getByTestId("map-navigation-wait"), "the map entry is handed back").toHaveCount(0);
  await expect(page.getByTestId("map-arrange-again")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("arrange-failed-from-library.png") });

  const asked = await layoutsAsked(page);
  const seen: number[] = [];
  await expect
    .poll(async () => {
      seen.push(await layoutsAsked(page));
      return seen.length;
    }, { message: "a stretch of polls while the notice stands", intervals: [100] })
    .toBeGreaterThanOrEqual(10);
  expect(seen, "a refused layout is not asked again on its own").toEqual(seen.map(() => asked));

  // The rail's address carries no `?e2e=1`, so the map's probe is closed here; the swap's mark counts the draw.
  const drawn = await draws(page);
  await refuseDesktopLayouts(page, null);
  await page.getByTestId("map-arrange-again").click();
  await expect.poll(() => draws(page), "Arrange again draws the map").toBe(drawn + 1);
  await expect(notice).toHaveCount(0);
});

test("a folder opened while its layout is refused shows its notice over no map, never the last folder's map", async ({ page }) => {
  const garden = "/Users/probe/garden";
  await countDraws(page);
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, writable: true, folders: { [DESKTOP_VAULT_ROOT]: vault(), [garden]: vault(["beds", "tools"]) } });
  await page.goto("/en/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await expect.poll(() => drawnNames(page), { timeout: 60_000 }).toEqual(FIRST_CAPABILITIES);

  await refuseDesktopLayouts(page, "layout-failed");
  await chooseDesktopFolder(page, garden);
  await page.getByTestId("vault-switch-chip").click();
  await page.getByTestId("vault-switch-pick-other").click();

  await expect(page.getByTestId("vault-switch-chip")).toHaveAttribute("aria-label", /garden/, { timeout: 60_000 });
  const notice = page.getByTestId("map-arrange-failed");
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("treeitem", { name: /^beds/ }), "the new folder's concepts reached the page").toBeVisible();
  expect(await page.evaluate(() => window.__atlasMap !== undefined), "the map's probe still reads the map").toBe(true);
  expect(await drawnNames(page), "the last folder's map is not drawn under the new folder's name").toEqual([]);
});

for (const [view, flag, idAttribute] of [["the hex board", "hex-board", "data-hex-id"]] as const) {
  test(`${view} keeps what it drew under the notice of a refused layout, and Arrange again draws the new one`, async ({ page }) => {
    const capabilities = () =>
      page.evaluate((attribute) => [...document.querySelectorAll(`[${attribute}^="capability:"]`)].map((el) => el.getAttribute(attribute)!.replace(/^.*[:/]/, "")).sort(), idAttribute);
    await page.addInitScript((key) => window.localStorage.setItem(`atlas.appearance.${key}`, "on"), flag);
    await openShop(page);
    await page.getByTestId("first-run-open").click();
    await expect.poll(capabilities, { timeout: 60_000 }).toEqual(FIRST_CAPABILITIES);

    await refuseDesktopLayouts(page, "layout-failed");
    const added = await addCapability(page, "refunds");
    const notice = page.getByTestId("map-arrange-failed");
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice).toHaveAttribute("data-code", "layout-failed");
    expect(await capabilities(), "what was drawn stays").toEqual(FIRST_CAPABILITIES);
    await page.screenshot({ path: test.info().outputPath("arrange-failed.png") });

    await refuseDesktopLayouts(page, null);
    await page.getByTestId("map-arrange-again").click();
    await expect.poll(capabilities).toEqual([...FIRST_CAPABILITIES, added].sort());
    await expect(notice).toHaveCount(0);
  });

  test(`${view} refused its first layout shows the map's ground under the notice, and Arrange again draws it`, async ({ page }) => {
    await page.addInitScript((key) => window.localStorage.setItem(`atlas.appearance.${key}`, "on"), flag);
    await openShop(page);
    await refuseDesktopLayouts(page, "layout-failed");
    await page.getByTestId("first-run-open").click();
    const notice = page.getByTestId("map-arrange-failed");
    await expect(notice).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("map-navigation-wait"), "the map entry is handed back").toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("first-refused.png") });

    await refuseDesktopLayouts(page, null);
    await page.getByTestId("map-arrange-again").click();
    await expect(page.locator(`[${idAttribute}^="capability:"]`)).toHaveCount(FIRST_CAPABILITIES.length);
    await expect(notice).toHaveCount(0);
  });

  test(`${view} of a folder opened while its layout is refused never shows the last folder's concepts`, async ({ page }) => {
    const garden = "/Users/probe/garden";
    await page.addInitScript((key) => window.localStorage.setItem(`atlas.appearance.${key}`, "on"), flag);
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, writable: true, folders: { [DESKTOP_VAULT_ROOT]: vault(), [garden]: vault(["beds", "tools"]) } });
    await page.goto("/en/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
    await page.getByTestId("first-run-open").click();
    const concepts = page.locator(`[${idAttribute}^="capability:"]`);
    await expect(concepts).toHaveCount(FIRST_CAPABILITIES.length, { timeout: 60_000 });

    await refuseDesktopLayouts(page, "layout-failed");
    await chooseDesktopFolder(page, garden);
    await page.getByTestId("vault-switch-chip").click();
    await page.getByTestId("vault-switch-pick-other").click();
    await expect(page.getByTestId("vault-switch-chip")).toHaveAttribute("aria-label", /garden/, { timeout: 60_000 });
    await expect(page.getByTestId("map-arrange-failed")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("treeitem", { name: /^beds/ }), "the new folder's concepts reached the page").toBeVisible();
    await expect(concepts, "the last folder's concepts are not listed under the new folder's name").toHaveCount(0);
  });
}
