import { expect, test } from "@playwright/test";

import { elementsByContainer, openDogfoodFlat, pressAt, readDial, readOpenTokens } from "./domain-star";
import { openStarFaults, readStar } from "../../../helpers/map-motion/open-star-judge";

// Every domain's star, at the widest and the narrowest free map, is judged in
// `src/widgets/ontology-map/ui/flat-motion/opened-star.test.tsx`. This journey proves the page at the
// narrowest one: the dock's own chrome and lens round the map, and a mouse that lands on the opened marks.
test("beside the agent dock, a pressed domain opens its star across the free map and a press on a member keeps the zoom", async ({ page }) => {
  await openDogfoodFlat(page, { width: 1280, height: 800 }, true);
  const elementsOf = await elementsByContainer(page);
  const tokens = await readOpenTokens(page);
  const rest = await readDial(page);
  const { domainId } = [...rest.clusters].sort((a, b) => b.capabilityIds.length - a.capabilityIds.length)[0]!;
  await pressAt(page, domainId, rest.discs.find((d) => d.id === domainId)!);
  const opened = await readDial(page);
  const star = readStar(opened, domainId, elementsOf);
  // The dock's lens may hide an element outside what it reviews, so the marks are asked for, not their number.
  expect(star.marks.some((m) => m.kind === "element"), "the star's elements are read").toBe(true);
  const answered = new Map(await page.evaluate((marks) => marks.map((m) => [`${m.x},${m.y}`, window.__atlasMap!.nodeAt!(m.x, m.y)] as const), star.marks));
  expect(openStarFaults(star, readStar(rest, domainId, elementsOf), elementsOf, tokens, (m) => answered.get(`${m.x},${m.y}`) ?? null)).toEqual([]);

  const smallest = star.marks.filter((m) => m.kind === "capability").sort((a, b) => a.r - b.r)[0]!;
  await pressAt(page, smallest.id, smallest);
  expect((await readDial(page)).zoomRatio, `${smallest.id} pressed in the opened star keeps its zoom`).toBeGreaterThanOrEqual(opened.zoomRatio * (1 - 1e-3));
});
