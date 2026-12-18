import { expect, test, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { installDesktopRailRuntime, writeDesktopFile } from "../../desktop-rail-arrival-harness";
import { waitForMapStill } from "../../settle";
import { joinRecordings, takeMapStage, type GestureRecording } from "../../gesture-kit/gesture-stage";
import { carryTrace, dragTrace, FLICK, holdTrace, letGoTrace, MOUSE_60, TRACKPAD_120, type HandProfile, type Point } from "../../gesture-kit/gesture-trace";
import { readAtlasMapPose } from "../../gesture-kit/map-pose";
import { conceptDragProblems } from "../../gesture-kit/node-drag-invariants";
import { restConcepts } from "../../gesture-kit/press-points";
import { checkRandomPaths } from "../../gesture-kit/random-paths";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const DOMAINS = ["orders", "catalog", "payments", "shipping"];
const CAPABILITIES_PER_DOMAIN = 4;
const HELD = "capabilities/orders-1";
/** A dropped node glides home for over two seconds before the next press, so this searches few paths by default. */
const RANDOM_DRAGS = 4;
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

interface SaveWindow extends Window { __worlds: { asked: number; drawn: number } }

/** Counts every map world asked for and drawn, from `world-swap.ts`'s user-timing marks, which a stopped page clock swallows. */
async function watchWorlds(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counts = ((window as unknown as SaveWindow).__worlds = { asked: 0, drawn: 0 });
    const mark = performance.mark.bind(performance);
    performance.mark = (name, options) => {
      if (name === "layoutRequested") counts.asked += 1;
      if (name === "layoutDrawn") counts.drawn += 1;
      return mark(name, options);
    };
  });
}

const worlds = (page: Page) => page.evaluate(() => ({ ...(window as unknown as SaveWindow).__worlds }));
const labelOf = (page: Page, id: string) => page.evaluate((nodeId) => window.__atlasMap!.nodes().find((n) => n.id === nodeId)?.label ?? null, id);
const drawnTexts = (page: Page) => page.evaluate(() => (window.__atlasMap!.dial!() as DialProbe).texts.map((t) => t.text));
const picture = (page: Page) => page.evaluate(() => ({
  camera: window.__atlasMap!.camera(), at: window.__atlasMap!.nodes().map((n) => [n.id, n.x, n.y]),
}));

/** Where a press takes the held concept now, in page pixels. */
async function pressPointOf(page: Page): Promise<Point> {
  const box = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const { x, y, grabs } = await page.evaluate((id) => {
    const node = window.__atlasMap!.nodes().find((n) => n.id === id)!;
    return { x: node.x, y: node.y, grabs: window.__atlasMap!.nodeAt!(node.x, node.y) };
  }, HELD_ID);
  expect(grabs, "a press on the node's centre takes it").toBe(HELD_ID);
  return { x: box.x + x, y: box.y + y };
}

async function openFolder(page: Page): Promise<void> {
  await page.clock.install();
  await watchWorlds(page);
  await installDesktopRailRuntime(page, folder(), undefined, { replaceFixture: true });
  await page.goto("/en/?guides=off&e2e=1");
  await page.getByTestId("first-run-open").click();
  await page.waitForFunction((count) => {
    const dial = window.__atlasMap?.dial?.();
    return dial?.owns === true && (dial as DialProbe).placement.state === "settled" && window.__atlasMap!.nodes().length === count;
  }, 1 + DOMAINS.length * (1 + CAPABILITIES_PER_DOMAIN), { timeout: 60_000 });
  await page.waitForFunction((id) => window.__atlasMap!.nodes().find((n) => n.id === id)?.draggable, HELD_ID);
  await waitForMapStill(page);
}

test.use({ viewport: { width: 1512, height: 900 } });

test("saves leave a held node in the hand, name it at once, and land the newest map on release", async ({ page }) => {
  test.setTimeout(120_000);
  await openFolder(page);
  const stage = await takeMapStage(page, readAtlasMapPose);
  const before = await worlds(page);

  // From the press to the release every frame is recorded: what the hand does, and the waits for a save to arrive.
  let hand = await pressPointOf(page);
  const holding: GestureRecording[] = [await stage.play(holdTrace(hand, [{ x: 60, y: 40 }], TRACKPAD_120))];
  hand = { x: hand.x + 60, y: hand.y + 40 };
  const carry = async (x: number, y: number, profile: HandProfile) => {
    holding.push(await stage.play(carryTrace(hand, [{ x, y }], profile, 8)));
    hand = { x: hand.x + x, y: hand.y + y };
  };
  const drawUntil = async (what: string, done: () => Promise<boolean>) => holding.push(await stage.drawUntil(what, done));

  await writeDesktopFile(page, "capabilities/catalog-2.md", capabilityNote("catalog 2", "catalog", "Another sentence nobody draws."));
  await carry(24, 8, TRACKPAD_120);
  await writeDesktopFile(page, `${HELD}.md`, capabilityNote("Refund an order", "orders"));
  await carry(-30, 12, MOUSE_60);
  await drawUntil("the held node takes its new name", async () => (await labelOf(page, HELD_ID)) === "Refund an order");
  expect(await worlds(page), "a body edit and a new name build no map").toEqual(before);

  // A title block is part of the layout, and so is a new concept: each asks for a new map, which waits.
  await writeDesktopFile(page, "domains/payments.md", note("kind: domain", "Money"));
  await carry(18, -24, FLICK);
  await drawUntil("the title block takes its new name", async () => (await drawnTexts(page)).includes("Money"));
  await writeDesktopFile(page, "capabilities/first-draft.md", capabilityNote("First draft", "catalog"));
  await carry(26, 10, TRACKPAD_120);
  await drawUntil("the new concept asks for a map", async () => (await worlds(page)).asked >= before.asked + 2);
  await writeDesktopFile(page, "capabilities/later-draft.md", capabilityNote("Later draft", "catalog"));
  await carry(12, 14, MOUSE_60);
  await drawUntil("the later concept asks for a map", async () => (await worlds(page)).asked >= before.asked + 3);
  await carry(-14, -6, TRACKPAD_120);
  expect(await worlds(page), "three maps are asked for and none is swapped in while the node is held").toEqual({ asked: before.asked + 3, drawn: before.drawn });
  expect(conceptDragProblems(joinRecordings(holding), HELD_ID)).toEqual([]);

  await stage.play(letGoTrace(hand));
  await stage.drawUntil("the newest map lands", async () => (await worlds(page)).drawn > before.drawn);
  await page.clock.resume();
  await waitForMapStill(page);
  const labels = await page.evaluate(() => window.__atlasMap!.nodes().map((n) => n.label));
  expect(labels).toEqual(expect.arrayContaining(["Refund an order", "Money", "First draft", "Later draft"]));
  expect((await worlds(page)).drawn, "only the newest map landed").toBe(before.drawn + 1);
});

test("a name saved in the middle of any drag leaves the node in the hand", async ({ page }) => {
  test.setTimeout(120_000);
  await openFolder(page);
  const stage = await takeMapStage(page, readAtlasMapPose);
  let saves = 0;
  await checkRandomPaths({
    name: "Flat node drag with a save",
    seed: 20261218,
    reachPx: 160,
    runs: RANDOM_DRAGS,
    problemsOf: async (offsets) => {
      await restConcepts(stage);
      const name = `Refund ${(saves += 1)}`;
      const whole = dragTrace(await pressPointOf(page), offsets, TRACKPAD_120, 8);
      const half = Math.ceil(whole.length / 2);
      const restFrom = whole[half]!.atMs;
      const first = await stage.play(whole.slice(0, half));
      await writeDesktopFile(page, `${HELD}.md`, capabilityNote(name, "orders"));
      const second = await stage.play(whole.slice(half).map((event) => ({ ...event, atMs: event.atMs - restFrom })));
      await stage.drawUntil(`the name ${name}`, async () => (await labelOf(page, HELD_ID)) === name);
      return conceptDragProblems(joinRecordings([first, second]), HELD_ID);
    },
  });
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
