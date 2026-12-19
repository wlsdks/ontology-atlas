import { expect, test, type Page } from "@playwright/test";

import { domainFrameFaults, FRAME_TOKENS, hubFrameFaults, namesUnder, type FrameTokens } from "../../../helpers/map-motion/selection-frame-judge";
import { deselect, elementsByContainer, openBusyHubs, pressAt, readDial, settleSelection, tokenOf } from "./domain-star";

/**
 * Headless Chromium on Linux hints web fonts and rounds each glyph to whole pixels, which makes a
 * name about 5% wider than macOS draws it. These names are sized to the unhinted width, so the
 * browser measures without hinting here.
 */
test.use({ launchOptions: { args: ["--font-render-hinting=none"] } });

const readTokens = async (page: Page) =>
  Object.fromEntries(await Promise.all(Object.entries(FRAME_TOKENS).map(async ([key, name]) => [key, await tokenOf(page, name)] as const))) as FrameTokens;

/** What covers the map: each side panel out to its canvas edge, the key's words and the command bar, in canvas px. */
const readCovers = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
  return [
    { what: "the explorer", at: '[data-testid="topology-index-panel"]', toLeft: true, toRight: false },
    { what: "the detail panel", at: '[data-testid="map-detail-panel"]', toLeft: false, toRight: true },
    { what: "the key", at: '[data-testid="topology-flat-key"] > div', toLeft: false, toRight: false },
    { what: "the command bar", at: '[data-testid="map-command-bar"]', toLeft: false, toRight: false },
  ].flatMap(({ what, at, toLeft, toRight }) => {
    const b = document.querySelector(at)?.getBoundingClientRect();
    return b && b.width > 0 ? [{ what, box: { minX: toLeft ? 0 : b.left - canvas.left, maxX: toRight ? canvas.width : b.right - canvas.left, minY: b.top - canvas.top, maxY: b.bottom - canvas.top } }] : [];
  });
});

// Every hub and every domain, in both windows, pressed from rest and from another selection, and every
// frame of a pan that carries a name onto the chrome are judged in
// `src/widgets/ontology-map/ui/flat-motion/selection-frame.test.tsx`. This journey proves the page at
// the narrowest free map: its own panels open beside the map, and a press and an explorer row select.
test("at 1512 wide a hub pressed on the map and a domain chosen in the explorer are framed and named clear of the page's panels", async ({ page }) => {
  await openBusyHubs(page, { width: 1512, height: 949 });
  const tokens = await readTokens(page);
  const rest = await readDial(page);
  const { freeRect } = rest;
  // The hub and the domain furthest right, which the detail panel covers unless the camera frames them.
  const rightmost = (ids: ReadonlySet<string>) => rest.discs.filter((d) => ids.has(d.id) && d.x < freeRect.maxX).sort((a, b) => b.x - a.x)[0]!;
  const hub = rightmost(new Set(rest.clusters.flatMap((c) => c.capabilityIds.filter((id) => id.endsWith("-0")))));
  const domain = rightmost(new Set(rest.clusters.map((c) => c.domainId)));

  await pressAt(page, hub.id, hub);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  const onHub = await readDial(page);
  expect(onHub.freeRect.maxX, "the detail panel takes the map's right side").toBeLessThan(freeRect.maxX);
  expect([...hubFrameFaults(onHub, hub.id, rest.zoomRatio, tokens), ...namesUnder(onHub, await readCovers(page))]).toEqual([]);

  await deselect(page);
  await page.locator(`[data-testid="topology-index-panel"] [data-index-row="${domain.id}"]`).click();
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.selection().nodeId)).toBe(domain.id);
  await settleSelection(page);
  const onDomain = await readDial(page);
  expect([...domainFrameFaults(onDomain, domain.id, await elementsByContainer(page), tokens), ...namesUnder(onDomain, await readCovers(page))]).toEqual([]);
});
