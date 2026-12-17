import { expect, test, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { installDesktopRailRuntime, writeDesktopFile } from "../../desktop-rail-arrival-harness";
import { waitForMapStill, waitFrames } from "../../settle";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const DOMAINS = ["orders", "catalog", "payments", "shipping"];
const CAPABILITIES_PER_DOMAIN = 4;
const HELD = "capabilities/orders-1";
/** How far the node may stray from where the hand took it, px: the rounding of one pointer step. */
const POINTER_SLACK_PX = 1;
const HELD_ID = "capability:orders-1";

const note = (fields: string, title: string, body = `${title} keeps one boundary of the product honest.`) =>
  `---\ntitle: ${title}\n${fields}\n---\n\n# ${title}\n\n${body}\n`;
const capabilityNote = (title: string, domain: string, body?: string) => note(`kind: capability\ndomain: domains/${domain}`, title, body);

function folder(): Record<string, string> {
  const files: Record<string, string> = { "shop.md": note(`kind: project\ndomains: [${DOMAINS.map((name) => `domains/${name}`).join(", ")}]`, "Shop") };
  for (const name of DOMAINS) {
    files[`domains/${name}.md`] = note("kind: domain", name);
    for (let c = 0; c < CAPABILITIES_PER_DOMAIN; c += 1) files[`capabilities/${name}-${c}.md`] = capabilityNote(`${name} ${c}`, name);
  }
  return files;
}

interface HeldFrame { kind: string; nodeId: string | null; away: number; camera: string; known: number }
interface SaveWindow extends Window {
  __worlds: { asked: number; drawn: number };
  __pointer: { x: number; y: number };
  __held: HeldFrame[] | null;
}

/** Counts every map world asked for and drawn (`world-swap.ts`'s user-timing marks) and where the pointer is. */
async function watchWorlds(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as SaveWindow;
    w.__worlds = { asked: 0, drawn: 0 };
    w.__pointer = { x: 0, y: 0 };
    w.__held = null;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "layoutRequested") w.__worlds.asked += 1;
        if (entry.name === "layoutDrawn") w.__worlds.drawn += 1;
      }
    }).observe({ type: "mark", buffered: true });
    addEventListener("pointermove", (event) => { w.__pointer = { x: event.clientX, y: event.clientY }; }, { capture: true });
  });
}

const worlds = (page: Page) => page.evaluate(() => ({ ...(window as unknown as SaveWindow).__worlds }));
const labelOf = (page: Page, id: string) => page.evaluate((nodeId) => window.__atlasMap!.nodes().find((n) => n.id === nodeId)?.label ?? null, id);
const drawnTexts = (page: Page) => page.evaluate(() => (window.__atlasMap!.dial!() as DialProbe).texts.map((t) => t.text));
const picture = (page: Page) => page.evaluate(() => ({
  camera: window.__atlasMap!.camera(), at: window.__atlasMap!.nodes().map((n) => [n.id, n.x, n.y]),
}));

async function openFolder(page: Page): Promise<void> {
  await watchWorlds(page);
  await installDesktopRailRuntime(page, folder(), undefined, { replaceFixture: true });
  await page.goto("/en/?guides=off&e2e=1");
  await page.getByTestId("first-run-open").click();
  await page.waitForFunction((count) => {
    const dial = window.__atlasMap?.dial?.();
    return dial?.owns === true && (dial as DialProbe).placement.state === "settled" && window.__atlasMap!.nodes().length === count;
  }, 1 + DOMAINS.length * (1 + CAPABILITIES_PER_DOMAIN), { timeout: 60_000 });
  await waitForMapStill(page);
}

test.use({ viewport: { width: 1512, height: 900 } });

test("saves leave a held node in the hand, name it at once, and land the newest map on release", async ({ page }) => {
  test.setTimeout(120_000);
  await openFolder(page);
  const box = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  await page.waitForFunction((id) => window.__atlasMap!.nodes().find((n) => n.id === id)?.draggable, HELD_ID);
  const start = await page.evaluate((id) => {
    const { x, y } = window.__atlasMap!.nodes().find((n) => n.id === id)!;
    return { x, y, grabs: window.__atlasMap!.nodeAt!(x, y) };
  }, HELD_ID);
  expect(start.grabs).toBe(HELD_ID);
  const before = await worlds(page);

  await page.mouse.move(box.x + start.x, box.y + start.y);
  await page.mouse.down();
  await page.mouse.move(box.x + start.x + 60, box.y + start.y + 40, { steps: 12 });
  await waitFrames(page);
  // Every frame from here to the release: who is held, the camera, and how far the node is from
  // where the hand took it, by the pointer of this frame or the one before, which the drawn frame followed.
  await page.evaluate((id) => {
    const w = window as unknown as SaveWindow;
    const taken = window.__atlasMap!.nodes().find((n) => n.id === id)!;
    const grip = { x: taken.x - w.__pointer.x, y: taken.y - w.__pointer.y };
    const frames: HeldFrame[] = (w.__held = []);
    let pointer = w.__pointer;
    const sample = () => {
      if (w.__held === null) return;
      const nodes = window.__atlasMap!.nodes();
      const node = nodes.find((n) => n.id === id);
      const held = window.__atlasMap!.interaction!();
      frames.push({
        kind: held.kind, nodeId: held.nodeId, known: nodes.length, camera: JSON.stringify(window.__atlasMap!.camera()),
        away: node ? Math.min(...[pointer, w.__pointer].map((at) => Math.hypot(node.x - at.x - grip.x, node.y - at.y - grip.y))) : Infinity,
      });
      pointer = w.__pointer;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, HELD_ID);
  const nudge = async (step: number) => page.mouse.move(box.x + start.x + 60 + step * 12, box.y + start.y + 40 + step * 4, { steps: 6 });

  await writeDesktopFile(page, "capabilities/catalog-2.md", capabilityNote("catalog 2", "catalog", "Another sentence nobody draws."));
  await nudge(1);
  await writeDesktopFile(page, `${HELD}.md`, capabilityNote("Refund an order", "orders"));
  await expect.poll(() => labelOf(page, HELD_ID), "the held node takes its new name").toBe("Refund an order");
  expect(await worlds(page), "a body edit and a new name build no map").toEqual(before);
  await nudge(2);

  // A title block is part of the layout, and so is a new concept: each asks for a new map, which waits.
  await writeDesktopFile(page, "domains/payments.md", note("kind: domain", "Money"));
  await expect.poll(() => drawnTexts(page), "the title block takes its new name").toContain("Money");
  await nudge(3);
  await writeDesktopFile(page, "capabilities/first-draft.md", capabilityNote("First draft", "catalog"));
  await expect.poll(async () => (await worlds(page)).asked).toBe(before.asked + 2);
  await nudge(4);
  await writeDesktopFile(page, "capabilities/later-draft.md", capabilityNote("Later draft", "catalog"));
  await expect.poll(async () => (await worlds(page)).asked).toBe(before.asked + 3);
  await nudge(5);
  expect((await worlds(page)).drawn, "no map is swapped in while the node is held").toBe(before.drawn);

  const held = await page.evaluate(() => {
    const w = window as unknown as SaveWindow;
    const frames = w.__held!;
    w.__held = null;
    return frames;
  });
  expect(held.length).toBeGreaterThan(20);
  expect([...new Set(held.map((frame) => `${frame.kind} ${frame.nodeId}`))], "the node never leaves the hand").toEqual([`node ${HELD_ID}`]);
  expect(new Set(held.map((frame) => frame.camera)).size, "the camera rests").toBe(1);
  expect(new Set(held.map((frame) => frame.known)).size, "no new concept is drawn").toBe(1);
  expect(Math.max(...held.map((frame) => frame.away)), "the node stays under the pointer").toBeLessThan(POINTER_SLACK_PX);

  await page.mouse.up();
  await expect.poll(async () => (await worlds(page)).drawn).toBe(before.drawn + 1);
  await waitForMapStill(page);
  const labels = await page.evaluate(() => window.__atlasMap!.nodes().map((n) => n.label));
  expect(labels).toEqual(expect.arrayContaining(["Refund an order", "Money", "First draft", "Later draft"]));
  expect((await worlds(page)).drawn, "only the newest map landed").toBe(before.drawn + 1);
});

test("a save that changes nothing drawn, and a new capability name, move nothing and build no map", async ({ page }) => {
  await openFolder(page);
  const before = { worlds: await worlds(page), picture: await picture(page) };
  await writeDesktopFile(page, "capabilities/orders-2.md", capabilityNote("orders 2", "orders", "Another sentence nobody draws."));
  // The folder's changes arrive in order, so the later name shows that the body edit was read.
  await writeDesktopFile(page, `${HELD}.md`, capabilityNote("Refund an order", "orders"));
  await expect.poll(() => drawnTexts(page)).toContain("Refund an order");
  await waitForMapStill(page);
  expect(await drawnTexts(page)).not.toContain("orders 1");
  expect({ worlds: await worlds(page), picture: await picture(page) }).toEqual(before);
});
