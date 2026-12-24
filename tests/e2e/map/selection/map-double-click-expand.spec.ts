import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForMapStill } from "../../settle";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/** A repeated click never becomes an undo: two taps in the double-click window must not deselect. */
type Probe = {
  dial: () => { owns: boolean; clusters: Array<{ domainId: string; chip: { x: number; y: number } }> };
  selection: () => { nodeId: string | null };
};

test("a double-click keeps the selection and does not undo it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await waitForMapStill(page);
  const chip = () =>
    page.evaluate(() => {
      const m = (window as unknown as { __atlasMap: Probe }).__atlasMap;
      const box = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
      const dial = m.dial();
      const c = dial.owns ? dial.clusters.find((cluster) => cluster.domainId === "domain:order") : undefined;
      return c ? { px: box.left + c.chip.x, py: box.top + c.chip.y } : null;
    });
  const selected = () => page.evaluate(() => (window as unknown as { __atlasMap: Probe }).__atlasMap.selection().nodeId);

  const at = await chip();
  expect(at, "the order domain was not found in the dial").not.toBeNull();
  const openBefore = new URL(page.url()).searchParams.get("open");
  await page.mouse.dblclick(at!.px, at!.py);
  await expect.poll(selected, { timeout: 20_000, message: "the second tap of the double-click undid the selection" }).toBe("domain:order");
  // The overview opens nothing: the expanded parents in the address stay as they were.
  expect(new URL(page.url()).searchParams.get("open")).toBe(openBefore);

  // A second double-click on the same domain keeps it selected too.
  await waitForMapStill(page, { what: "camera" });
  const again = await chip();
  await page.mouse.dblclick(again!.px, again!.py);
  await waitForMapStill(page, { what: "camera" });
  expect(await selected()).toBe("domain:order");
});

test("the second press reaches the map when the first opened a panel under the pointer", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await page.clock.install();
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await waitForMapStill(page);
  const canvas = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const domains = () =>
    page.evaluate(() => (window as unknown as { __atlasMap: Probe }).__atlasMap.dial().clusters.map((cluster) => ({ id: cluster.domainId, ...cluster.chip })));
  // Brings the rightmost domain to where the panel opens, clear of the window's edge.
  const rightmost = (await domains()).toSorted((a, b) => b.x - a.x)[0]!;
  const target = canvas.width - 220;
  const ground = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height - 24 };
  await page.mouse.move(ground.x, ground.y);
  await page.mouse.down();
  await page.mouse.move(ground.x + target - rightmost.x, ground.y, { steps: 12 });
  await page.mouse.move(ground.x + target - rightmost.x, ground.y + 1);
  await page.mouse.up();
  await waitForMapStill(page, { what: "camera" });
  const at = (await domains()).find((domain) => domain.id === rightmost.id)!;
  const point = { x: canvas.x + at.x, y: canvas.y + at.y };

  // The page's clock waits between the presses: looking at the panel took a slow machine longer than a double click may last.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await page.mouse.click(point.x, point.y);
  await page.clock.runFor(100);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  const box = (await page.getByTestId("map-detail-panel").boundingBox())!;
  expect(point.x, "the panel did not open under the pointer").toBeGreaterThan(box.x);
  await page.mouse.click(point.x, point.y);
  await page.clock.resume();
  await waitForMapStill(page, { what: "camera" });
  expect(await page.evaluate(() => (window as unknown as { __atlasMap: Probe }).__atlasMap.selection().nodeId)).toBe(rightmost.id);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The window closed with the gesture, so the panel answers again.
  await page.getByTestId("map-detail-panel-close").click();
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);
});
