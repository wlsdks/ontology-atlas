import { expect, test, type Page } from "@playwright/test";

import { waitForMapStill } from "../../settle";
import { canvasBox, openDogfoodFlat, pressAt, readDial, settleSelection } from "./domain-star";
import { glideFaults, overviewOf, sameFitFaults, type CameraSample } from "../../../helpers/map-motion/camera-motion-judge";
import { MAP_CHAT_DOOR, openMapWidth } from "../../map-chat-door";

const readOverview = async (page: Page) => overviewOf(await readDial(page), (await canvasBox(page)).width);

/** Records the drawn zoom and centre on every frame until `stopSamples`. */
const startSamples = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __frameSamples: CameraSample[]; __sampling: boolean };
  w.__frameSamples = [];
  w.__sampling = true;
  const tick = (t: number) => {
    const { x, y, scale } = window.__atlasMap!.camera()!;
    w.__frameSamples.push({ t, zoom: scale, x, y });
    if (w.__sampling) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const stopSamples = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __frameSamples: CameraSample[]; __sampling: boolean };
  w.__sampling = false;
  return w.__frameSamples;
});

// The return while the dock still closes, with the dock opened over a selection, and under reduced
// motion is judged in `src/widgets/ontology-map/ui/flat-motion/deselect-return.test.tsx`. This journey
// proves the page: its own dock hands the map its width back, and the Escape key reaches the map.
test("a domain pressed beside the open agent dock: with the dock closed again, Escape glides back to the overview the map loaded with", async ({ page }) => {
  await openDogfoodFlat(page, { width: 1410, height: 840 }, false);
  const loaded = await readOverview(page);
  await page.getByTestId(MAP_CHAT_DOOR).click();
  await expect(page.getByTestId("analysis-workbench")).toBeVisible();
  await expect.poll(() => openMapWidth(page), "the dock takes width from the map").toBeLessThan(loaded.canvasWidth);
  await waitForMapStill(page, { what: "camera" });

  const dial = await readDial(page);
  const { domainId } = dial.clusters[0]!;
  await pressAt(page, domainId, dial.discs.find((d) => d.id === domainId)!);
  await page.getByTestId("analysis-workbench-close").click();
  await expect(page.getByTestId("analysis-workbench")).toBeHidden();
  await expect.poll(() => openMapWidth(page)).toBe(loaded.canvasWidth);
  await waitForMapStill(page, { what: "camera" });

  await startSamples(page);
  await page.getByTestId("ontology-map-canvas").focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.selection().nodeId)).toBeNull();
  await settleSelection(page);
  const samples = await stopSamples(page);
  expect([...sameFitFaults(await readOverview(page), loaded), ...glideFaults(samples)]).toEqual([]);
});
