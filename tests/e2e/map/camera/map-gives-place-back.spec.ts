import { expect, test, type Page } from "@playwright/test";

import koMessages from "../../../../messages/ko.json" with { type: "json" };
import type { WorkaroundPlace, WorkaroundReport } from "../../../../src/shared/lib/workarounds";
import { FIRST_RUN_STARTER_DISMISSED_KEY } from "../../../../src/features/first-run-starter/model/first-run-starter-dismiss";
import "../../atlas-map-probe";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { answerWorkarounds, serveFakeWorkarounds } from "../../fake-workarounds-commands";
import { navigateInApp } from "../../navigate-in-app";
import { waitForMapStill } from "../../settle";
import { openMapOnApp, READY_AGENT } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";

/**
 * A person opens a path, a set, the workarounds lens or the chat beside the map and comes back: the
 * map shows both ends of what they asked for in the room it has, and stands again where it was,
 * unless they moved it meanwhile.
 */

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const FROM = "capability:coupon-redeem";
const TO = "capability:checkout";
const words = koMessages.constellations;

const camera = (page: Page) => page.evaluate(() => {
  const { x, y, scale } = window.__atlasMap!.cameraTarget!()!;
  return [x, y, scale * 1000].map((value) => Math.round(value));
});
/** Both ends of the path, as drawn, against the map left free of the list, the chat and the toolbar. */
const pathEnds = (page: Page) => page.evaluate(([from, to]) => {
  const map = window.__atlasMap!;
  const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
  const { left, right } = map.obstacleInsets()!;
  const named = new Set(map.labels().map((label) => label.nodeId));
  return [from!, to!].map((id) => {
    const node = map.nodes().find((candidate) => candidate.id === id)!;
    return { id, named: named.has(id), whole: node.x > left && node.x < canvas.width - right && node.y > 60 && node.y < canvas.height - 60 };
  });
}, [FROM, TO]);
const BOTH_ENDS = [FROM, TO].map((id) => ({ id, named: true, whole: true }));

async function openMap(page: Page, [width, height]: readonly [number, number], index: "expanded" | "collapsed") {
  await page.setViewportSize({ width, height });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), READY_AGENT, { replaceFixture: true });
  await page.addInitScript((key) => window.sessionStorage.setItem(key, "1"), FIRST_RUN_STARTER_DISMISSED_KEY);
  await serveFakeWorkarounds(page);
  const address = `/ko/topology/?guides=off&e2e=1&index=${index}`;
  await openMapOnApp(page, address);
  await expect.poll(() => page.evaluate(() => window.__atlasMap?.nodes().length ?? 0), { timeout: 60_000 }).toBeGreaterThan(20);
  await waitForMapStill(page);
  return address;
}

/** The person's own view: pressed on the page, not on the canvas, as after any button. */
async function zoomIn(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const before = await camera(page);
  await page.keyboard.press("+");
  await expect.poll(() => camera(page), { message: "the map's own + did nothing with no control in focus" }).not.toEqual(before);
  await waitForMapStill(page);
  return camera(page);
}

const drawPath = async (page: Page, address: string) => {
  await navigateInApp(page, `${address}&mode=path&pathFrom=${FROM}&pathTo=${TO}`);
  await expect(page.getByTestId("topology-path-chip-clear")).toBeVisible();
};

/** Keeps where the map stood on every frame drawn until `stopWatching`. */
const watchFrames = (page: Page) => page.evaluate(() => {
  const seen: number[][] = [];
  const watched = window as unknown as { __seen?: number[][]; __watching?: boolean };
  watched.__seen = seen;
  watched.__watching = true;
  const frame = () => {
    const { x, y, scale } = window.__atlasMap!.camera()!;
    const last = seen.at(-1);
    if (!last || last[0] !== x || last[1] !== y || last[2] !== scale) seen.push([x, y, scale]);
    if (watched.__watching) requestAnimationFrame(frame);
  };
  frame();
});
const stopWatching = (page: Page) => page.evaluate(() => {
  const watched = window as unknown as { __seen: number[][]; __watching: boolean };
  watched.__watching = false;
  return watched.__seen;
});
/** The longest single step of the journey, as a share of all of it. */
function longestStep(seen: number[][]): number {
  const first = seen[0]!, last = seen.at(-1)!;
  const at = ([x, y, scale]: number[]) => [(first[0]! - x!) * scale!, (first[1]! - y!) * scale!, scale! * 500];
  const apart = (a: number[], b: number[]) => { const [p, q] = [at(a), at(b)]; return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!); };
  return Math.max(...seen.slice(1).map((place, i) => apart(place, seen[i]!))) / apart(first, last);
}

for (const [size, index] of [[[1512, 950], "expanded"], [[1040, 720], "collapsed"]] as const) {
  test(`a path at ${size[0]} stands whole with both ends named, moves there smoothly and gives the place back`, async ({ page }) => {
    test.setTimeout(120_000);
    const address = await openMap(page, size, index);
    const place = await zoomIn(page);

    await watchFrames(page);
    await drawPath(page, address);
    await expect.poll(() => pathEnds(page), { timeout: 15_000 }).toEqual(BOTH_ENDS);
    await waitForMapStill(page);
    const there = await stopWatching(page);
    expect(there.length, "the map jumped to the path").toBeGreaterThan(5);
    expect(await pathEnds(page)).toEqual(BOTH_ENDS);

    await watchFrames(page);
    await page.getByTestId("topology-path-chip-clear").click();
    await expect.poll(() => camera(page)).toEqual(place);
    await waitForMapStill(page);
    const back = await stopWatching(page);
    expect(back.length, "the map jumped back").toBeGreaterThan(5);
    test.info().annotations.push({ type: "longest step", description: `${longestStep(there).toFixed(2)} there, ${longestStep(back).toFixed(2)} back` });

    // Moved while the path is open, the map is where the person put it.
    await drawPath(page, address);
    await expect.poll(() => pathEnds(page), { timeout: 15_000 }).toEqual(BOTH_ENDS);
    await waitForMapStill(page);
    const own = await zoomIn(page);
    await page.getByTestId("topology-path-chip-clear").click();
    await expect(page.getByTestId("topology-path-chip-clear")).toHaveCount(0);
    await waitForMapStill(page);
    expect(await camera(page)).toEqual(own);
  });
}

test("the workarounds lens gives the place back, and the concept list with it", async ({ page }) => {
  test.setTimeout(120_000);
  await openMap(page, [1512, 950], "expanded");
  const concepts = ["capabilities/checkout", "capabilities/coupon-redeem", "capabilities/refund-request"];
  const places = concepts.map((id, at): WorkaroundPlace => ({
    id: `concept:${id}`, conceptId: id, folder: "src", count: 9 - at, countEightWeeksAgo: null, rank: (at + 1) as WorkaroundPlace["rank"],
    shapes: [{ shape: "focusLater", count: 9 - at, example: { shape: "focusLater", file: "src/a.ts", line: 1, text: "requestAnimationFrame(focus)" }, fixBranch: "atlas/fix-a" }], files: [{ file: "src/a.ts", count: 9 - at }],
  }));
  const report: WorkaroundReport = {
    status: "ready", total: 24, filesCounted: 40, unreadable: 0, offMapTotal: 0, places, historyStart: null, head: "c1",
    weeks: ["2026-12-07", "2026-12-14"].map((weekStart, at) => ({ weekStart, commit: `c${at}`, total: 24, byPlace: Object.fromEntries(places.map((entry) => [entry.id, entry.count])) })),
  };
  await answerWorkarounds(page, report);
  for (const leave of ["w", "Escape"]) {
    const place = await camera(page);
    await page.keyboard.press("w");
    await expect(page.getByTestId("workarounds-lens")).toBeVisible();
    await expect.poll(() => camera(page), { message: "the lens never framed its concepts" }).not.toEqual(place);
    await waitForMapStill(page);
    await page.keyboard.press(leave);
    await expect(page.getByTestId("workarounds-lens")).toHaveCount(0);
    await expect.poll(() => camera(page), { message: `left with ${leave}` }).toEqual(place);
    await waitForMapStill(page);
    expect(await camera(page)).toEqual(place);
    if (leave === "w") await zoomIn(page);
  }
});

test("a set gives the place back when it is let go, and when it is deleted while open", async ({ page }) => {
  test.setTimeout(120_000);
  await openMap(page, [1512, 950], "expanded");
  const place = await zoomIn(page);
  const openList = async () => {
    await page.getByTestId("topology-view-3d").click();
    await page.getByTestId("saved-constellations-open").click();
  };
  await openList();
  await page.getByTestId("saved-constellations-create").click();
  await page.getByLabel(words.nameLabel).fill("반품");
  for (const at of [3, 4]) await page.getByTestId("constellation-member-picker").getByRole("checkbox").nth(at).check({ force: true });
  await page.getByRole("button", { name: words.save, exact: true }).click();
  const chip = page.getByTestId("saved-constellation-active");
  const setRow = page.getByTestId("saved-constellations-list").getByRole("button", { name: /^반품/ });
  await expect(chip.or(setRow).first()).toBeVisible();
  if (!(await chip.isVisible())) await setRow.click();
  await expect(chip).toBeVisible();
  await expect.poll(() => camera(page), { message: "the set was never framed" }).not.toEqual(place);
  await waitForMapStill(page);
  await chip.click();
  await expect.poll(() => camera(page), { message: "let go" }).toEqual(place);

  await openList();
  await setRow.click();
  await expect(chip).toBeVisible();
  await waitForMapStill(page);
  await openList();
  await page.getByRole("button", { name: words.edit, exact: true }).click();
  await page.getByRole("button", { name: words.delete, exact: true }).click();
  await page.getByRole("button", { name: words.confirmDelete, exact: true }).click();
  await expect(chip).toHaveCount(0);
  await waitForMapStill(page);
  expect(await camera(page), "deleted while open").toEqual(place);
});

test("the map fills the room beside the chat in a small window, and all of it once the chat closes", async ({ page }) => {
  test.setTimeout(120_000);
  await openMap(page, [1040, 720], "collapsed");
  const whole = await camera(page);
  await page.getByTestId("topology-vault-agent-toggle").click();
  await expect(page.getByTestId("analysis-workbench")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect().width)).toBeLessThan(700);
  await waitForMapStill(page);
  const drawnShare = () => page.evaluate(() => {
    const map = window.__atlasMap!;
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    const across = map.nodes().filter((node) => !node.hidden && node.alpha !== 0).map((node) => node.x);
    return (Math.max(...across) - Math.min(...across)) / canvas.width;
  });
  expect(await drawnShare()).toBeGreaterThan(0.62);
  await page.getByTestId("analysis-workbench-close").click();
  await expect(page.getByTestId("analysis-workbench")).toHaveCount(0);
  await waitForMapStill(page);
  expect(await camera(page)).toEqual(whole);
});
