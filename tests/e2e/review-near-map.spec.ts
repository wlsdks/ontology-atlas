import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { askServeProgram } from "../../scripts/design/look/source-text-program.mjs";
import { installMapCheckBridge } from "./automations-map-check-fixture";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { waitForMapSettled, waitFrames } from "./settle";

/**
 * The map beside a document in Review: what stands round the concept in question, named and pressable,
 * and a document read in place while the question stays. The folder is `samples/storefront`, whose
 * refund changed after it was checked.
 */

const ROOT = path.join(import.meta.dirname, "../../samples/storefront");
const DOCS = Object.fromEntries(readdirSync(ROOT, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
  .map((entry) => path.join(entry.parentPath, entry.name))
  .map((file) => [path.relative(ROOT, file), readFileSync(file, "utf8")]));

interface Probe {
  nodes(): { id: string; x: number; y: number; hidden: boolean }[];
  labels(): { nodeId: string; text: string; minX: number; maxX: number; minY: number; maxY: number }[];
  camera(): { x: number; y: number; scale: number; width: number; height: number };
  selection(): { nodeId: string | null };
}
const probed = <T>(page: Page, read: (map: Probe) => T) => page.evaluate(`(${read.toString()})(window.__atlasMap)`) as Promise<T>;

async function openFolder(page: Page, size: { width: number; height: number }, docs = DOCS) {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem("atlas.talk.open", "off"));
  await installMapCheckBridge(page, { docs });
  await openFolderFromFirstRun(page, "en");
}

async function openReview(page: Page, size = { width: 1728, height: 1085 }) {
  await openFolder(page, size);
  await navigateInApp(page, "/en/changes/?e2e=1");
  await expect(page.getByTestId("review-relations")).toBeVisible({ timeout: 30_000 });
}

/** Where a concept stands on the page, by its id. */
async function placeOf(page: Page, id: string) {
  const box = (await page.getByTestId("review-map").locator("canvas").first().boundingBox())!;
  const node = (await probed(page, (map) => map.nodes())).find((each) => each.id === id)!;
  return { x: box.x + node.x, y: box.y + node.y };
}

const scrolled = (page: Page) => page.getByTestId("review-pane-scroll").evaluate((pane) => pane.scrollTop);

test("the concept in question stands on the map with its domain and what it relates to, all named and none cut", async ({ page }) => {
  await openReview(page);
  await waitForMapSettled(page);
  const { labels, camera, nodes } = await probed(page, (map) => ({ labels: map.labels(), camera: map.camera(), nodes: map.nodes() }));
  expect(labels.map((label) => label.nodeId)).toEqual(expect.arrayContaining(["capability:refund", "domain:order", "capability:refund-review", "capability:payment-cancel"]));
  expect(nodes.length).toBeGreaterThan(10);
  for (const label of labels) {
    expect(label.minX, label.text).toBeGreaterThanOrEqual(0);
    expect(label.maxX, label.text).toBeLessThanOrEqual(camera.width);
    expect(label.maxY, label.text).toBeLessThanOrEqual(camera.height);
  }
  await expect(page.getByTestId("review-map")).toContainText("concepts near it");
});

/** A document that asks about nothing else on the map, so the map stands beside it on Needs you. */
const THIN = {
  ...DOCS,
  "capabilities/refund-review.md": DOCS["capabilities/refund-review.md"]!
    .replace(/^(?:dependencies|relation_notes):.*\n/gm, "")
    .replace(/- Does a partial refund.*/, "- How large is a small amount?"),
};

async function openNeedsYou(page: Page, size: { width: number; height: number }) {
  const notes = Object.entries(THIN).map(([file, text]) => [file.slice(0, -".md".length), text]);
  const { ok: rows } = await askServeProgram({ command: "for_you_rows_in_texts", notes, locale: "en", answered: [] }) as { ok: unknown };
  await page.addInitScript((read) => {
    // The bridge is set after this script, so its `invoke` is wrapped when the page first asks for it.
    let internals: { invoke: (command: string, ...rest: unknown[]) => Promise<unknown> } | undefined;
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      get: () => internals,
      set: (given: NonNullable<typeof internals>) => {
        const base = given.invoke.bind(given);
        given.invoke = (command, ...rest) => (command === "for_you_rows" ? Promise.resolve(read) : base(command, ...rest));
        internals = given;
      },
    });
  }, rows);
  await openFolder(page, size, THIN);
  await navigateInApp(page, "/en/for-you/?e2e=1");
  await page.getByTestId("for-you-row").filter({ hasText: "How large is a small amount?" }).click({ timeout: 30_000 });
}

/** The room left on each side of everything the map draws, its concepts and their names, and of the names alone. */
async function roomAround(page: Page) {
  const { labels, camera, nodes } = await probed(page, (map) => ({ labels: map.labels(), camera: map.camera(), nodes: map.nodes() }));
  const boxes = nodes.filter((node) => !node.hidden).map(({ x, y }) => ({ minX: x, maxX: x, minY: y, maxY: y }));
  const room = (all: { minX: number; maxX: number; minY: number; maxY: number }[]) => ({
    left: Math.min(...all.map((box) => box.minX)), right: camera.width - Math.max(...all.map((box) => box.maxX)),
    top: Math.min(...all.map((box) => box.minY)), bottom: camera.height - Math.max(...all.map((box) => box.maxY)),
  });
  return { camera, drawing: room([...boxes, ...labels]), names: room(labels) };
}

for (const size of [{ width: 1728, height: 1085 }, { width: 1920, height: 1050 }]) for (const [screen, open] of [["Review", openReview], ["Needs you", openNeedsYou]] as const) {
  test(`the whole drawing, names included, fills the map's area and stands in its middle on ${screen} at ${size.width}`, async ({ page }) => {
    await open(page, size);
    await expect(page.getByTestId("review-map")).toBeVisible();
    await waitForMapSettled(page);
    const { camera, drawing, names } = await roomAround(page);
    const wide = 1 - (drawing.left + drawing.right) / camera.width;
    const high = 1 - (drawing.top + drawing.bottom) / camera.height;
    expect(Math.max(wide, high), "the share of the area it fills").toBeGreaterThan(0.75);
    expect(Math.abs(drawing.left - drawing.right), "in the middle across").toBeLessThanOrEqual(24);
    expect(Math.abs(drawing.top - drawing.bottom), "in the middle down").toBeLessThanOrEqual(24);
    for (const [side, px] of Object.entries(names)) expect(px, `a name to the ${side} edge`).toBeGreaterThanOrEqual(24);
  });
}

test("a pressed concept is read in place, the map holds still, and Back and Escape return to the same line", async ({ page }) => {
  await openReview(page, { width: 1728, height: 800 });
  await waitForMapSettled(page);
  const pane = page.getByTestId("review-pane-scroll");
  await pane.hover({ position: { x: 200, y: 300 } });
  await page.mouse.wheel(0, 240);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  const at = await scrolled(page);
  const before = await probed(page, (map) => map.camera());

  const checkout = await placeOf(page, "capability:checkout");
  await page.mouse.move(checkout.x, checkout.y);
  await expect(page.getByTestId("review-map").locator("canvas").first()).toHaveCSS("cursor", "pointer");
  await page.mouse.click(checkout.x, checkout.y);
  await expect(page).toHaveURL(/read=capabilities%2Fcheckout/);
  await expect(pane.getByRole("heading", { name: /^Checkout/ })).toBeVisible();
  await expect(page.getByTestId("review-docked").getByTestId("review-asked")).toBeInViewport();
  await expect.poll(() => probed(page, (map) => map.selection().nodeId)).toBe("capability:checkout");
  await waitForMapSettled(page);
  expect(await probed(page, (map) => map.camera()), "the map does not move").toEqual(before);
  expect(await scrolled(page), "another document starts at its top").toBe(0);

  await page.goBack();
  await expect(page.getByTestId("review-docked")).toHaveCount(0);
  await expect.poll(() => scrolled(page), "Back").toBe(at);

  const relation = page.getByTestId("review-relations").getByRole("button").first();
  await relation.scrollIntoViewIfNeeded();
  const from = await scrolled(page);
  await relation.click();
  await expect(page.getByTestId("review-read-back")).toBeFocused();
  // One read after another keeps one step.
  await page.getByTestId("review-relations").getByRole("button").first().click();
  await expect(page.getByTestId("review-docked")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("review-docked")).toHaveCount(0);
  await expect(page).not.toHaveURL(/read=/);
  await expect.poll(() => scrolled(page), "Escape").toBe(from);
});

test("what is read stays through a visit elsewhere, and leaves with its question", async ({ page }) => {
  await openReview(page);
  await page.getByTestId("review-relations").getByRole("button").first().click();
  await expect(page.getByTestId("review-docked")).toBeVisible();
  await page.getByTestId("review-question").getByRole("link", { name: /map/i }).click();
  await expect(page).toHaveURL(/topology/);
  await page.goBack();
  await expect(page.getByTestId("review-docked")).toBeVisible();
  await page.getByTestId("review-row").nth(1).click();
  await expect(page.getByTestId("review-docked")).toHaveCount(0);
  await expect(page).not.toHaveURL(/read=/);
  await expect(page.getByTestId("review-row").nth(1)).toHaveAttribute("aria-selected", "true");
});

test("a pane without room for a map keeps the document in its middle and draws none", async ({ page }) => {
  await openReview(page, { width: 1250, height: 800 });
  await expect(page.getByTestId("review-map")).toHaveCount(0);
  const { left, right, pane } = await page.getByTestId("review-question").evaluate((article) => {
    const text = article.querySelector("article")!.getBoundingClientRect();
    const box = article.getBoundingClientRect();
    return { left: text.left - box.left, right: box.right - text.right, pane: box.width };
  });
  expect(pane).toBeGreaterThan(704);
  expect(Math.abs(left - right)).toBeLessThanOrEqual(16);
});

test("the map draws nothing at rest", async ({ page }) => {
  await page.addInitScript(() => {
    const drawn = { frames: 0, last: -1 };
    Object.assign(window, { __drawn: drawn });
    const { beginPath } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.beginPath = function counted(this: CanvasRenderingContext2D) {
      const now = document.timeline.currentTime as number;
      if (this.canvas.closest?.('[data-testid="review-map"]') && drawn.last !== now) Object.assign(drawn, { frames: drawn.frames + 1, last: now });
      beginPath.call(this);
    };
  });
  await openReview(page);
  await waitForMapSettled(page);
  const frames = () => page.evaluate(() => (window as unknown as { __drawn: { frames: number } }).__drawn.frames);
  await expect.poll(async () => {
    const start = await frames();
    await waitFrames(page, 30);
    return (await frames()) - start;
  }, "a still map stops drawing").toBe(0);
  const settled = await frames();
  await waitFrames(page, 120);
  expect(await frames()).toBe(settled);
});
