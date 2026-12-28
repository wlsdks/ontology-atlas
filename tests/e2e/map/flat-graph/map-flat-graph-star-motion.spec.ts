import { expect, test, type Page } from "@playwright/test";

import { elementsByContainer, openDogfoodFlat, paintedOverGround, readDial, RECORD_SURROUNDINGS, settleSelection } from "./domain-star";
import chromeRecord from "../../../fixtures/map-vault/flat-map-chrome.json" with { type: "json" };
import { describeMotion, motionOf, sampleOf, starMotionFaults, type Sample } from "../../../helpers/map-motion/star-motion-judge";

/** A drawn disc stands at least this far from the ground, in one colour channel of 255. */
const PAINTED_LEVELS = 24;

/** Samples the drawn marks in `ids` on every animation frame until `stopSampling`. */
async function startSampling(page: Page, ids: readonly string[]): Promise<void> {
  // The page reads a frame with the same function the simulated tests read theirs with.
  await page.evaluate(`window.__sampleOf = ${sampleOf.toString()}`);
  await page.evaluate((watched) => {
    const w = window as unknown as { __starSamples: Sample[]; __starSampling: boolean; __starPressAt: number | null; __sampleOf: typeof sampleOf };
    const keep = new Set(watched);
    w.__starSamples = [];
    w.__starSampling = true;
    w.__starPressAt = null;
    for (const press of ["pointerdown", "keydown"]) addEventListener(press, () => { w.__starPressAt ??= performance.now(); }, { capture: true, once: true });
    const canvas = document.querySelector<HTMLCanvasElement>("[data-testid='ontology-map-canvas']")!;
    const tick = (t: number) => {
      w.__starSamples.push(w.__sampleOf(t, window.__atlasMap!.dial!() as Parameters<typeof sampleOf>[1], { width: canvas.clientWidth, height: canvas.clientHeight }, keep));
      if (w.__starSampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ids);
}

async function stopSampling(page: Page): Promise<{ samples: Sample[]; pressAt: number }> {
  await settleSelection(page);
  return page.evaluate(() => new Promise<{ samples: Sample[]; pressAt: number }>((resolve) => {
    const w = window as unknown as { __starSamples: Sample[]; __starSampling: boolean; __starPressAt: number | null };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      w.__starSampling = false;
      resolve({ samples: w.__starSamples, pressAt: w.__starPressAt ?? Number.NaN });
    }));
  }));
}

// Every motion of a star is judged frame by frame in `src/widgets/ontology-map/ui/flat-motion/star-motion.test.tsx`,
// on a stopped clock. This journey proves the page: a real mouse and key reach the map, its own clock
// and fonts draw the same smooth motion, and the canvas shows it.
test("a mouse press opens a domain's star smoothly on the page's canvas and Escape closes it", async ({ page }) => {
  await openDogfoodFlat(page, { width: 1410, height: 840 }, false);
  const elementsOf = await elementsByContainer(page);
  const dial = await readDial(page);
  const starOf = ({ domainId, capabilityIds }: (typeof dial.clusters)[number]) => [domainId, ...capabilityIds, ...[domainId, ...capabilityIds].flatMap((id) => elementsOf.get(id) ?? [])];
  const cluster = [...dial.clusters].sort((a, b) => starOf(b).length - starOf(a).length)[0]!;
  const star = new Set(starOf(cluster));
  const selection = () => page.evaluate(() => window.__atlasMap!.selection().nodeId);

  await startSampling(page, [...star]);
  const at = dial.discs.find((d) => d.id === cluster.domainId)!;
  const box = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const lanes = await page.evaluate(() => Object.fromEntries(["left", "right", "top", "bottom"].map((side) => [side, Number(getComputedStyle(document.documentElement).getPropertyValue(`--map-safe-inset-${side}`))])));
  const { rest } = chromeRecord["1410x840 dock closed"];
  expect({ box, lanes }, `the map stands elsewhere on the page than the simulated tests have it: no motion is at fault. Record the page again:\n${RECORD_SURROUNDINGS}`).toEqual({ box: rest.canvas, lanes: rest.lanes });
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect.poll(selection).toBe(cluster.domainId);
  const opening = motionOf(await stopSampling(page), [star], true);
  expect(starMotionFaults(opening, "opening"), describeMotion("domain press", opening)).toEqual([]);

  const member = (await readDial(page)).discs.find((d) => cluster.capabilityIds.includes(d.id!))!;
  expect(await paintedOverGround(page, member), `the canvas paints ${member.id} where the map says it stands`).toBeGreaterThan(PAINTED_LEVELS);

  await startSampling(page, [...star]);
  await page.getByTestId("ontology-map-canvas").focus();
  await page.keyboard.press("Escape");
  await expect.poll(selection).toBeNull();
  const closing = motionOf(await stopSampling(page), [star], false);
  expect(starMotionFaults(closing, "handover"), describeMotion("deselect", closing)).toEqual([]);
});
