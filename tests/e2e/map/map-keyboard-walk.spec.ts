import { expect, test } from "@playwright/test";
import ko from "../../../messages/ko.json" with { type: 'json' };
import { FIRST_RUN_STARTER_DISMISSED_KEY } from "../../../src/features/first-run-starter/model/first-run-starter-dismiss";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { openMapOnApp } from "./open-map-on-app";
import { storefrontSampleFiles } from "./storefront-sample-files";
// The `window.__atlasMap` type is declared in exactly one place — two copies raise TS2717.
import "../atlas-map-probe";
import { waitForMapStill, waitForPageSettled, waitFrames } from "../settle";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * **Walking the map by keyboard.**
 *
 * This canvas is a picture, so pressing Tab had nowhere to go among the nodes. It
 * could take focus (`tabIndex=0`) but **there were zero things a key could do**. So
 * what this spec measures is not "can focus reach it" but **"did pressing a key
 * move to another node"**.
 *
 * Verdicts come from `window.__atlasMap.selection()`; no screen coordinates are
 * clicked. Verifying by coordinates would prove the spec's own claim (that the map
 * is usable without coordinates) by the opposite means.
 */

const DIRECTIONS = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"] as const;

async function focusCanvas(page: import("@playwright/test").Page) {
  const canvas = page.getByTestId("ontology-map-canvas");
  await canvas.waitFor({ state: "visible", timeout: 20_000 });
  await canvas.focus();
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__atlasMap)), { timeout: 15_000 })
    .toBe(true);
  // The first arrow starts from the concept nearest the screen's centre, so it waits for the camera to rest there.
  await waitForMapStill(page);
  return canvas;
}

const selectedId = (page: import("@playwright/test").Page) =>
  page.evaluate(() => window.__atlasMap?.selection().nodeId ?? null);

/**
 * Press once, then wait until it moves; answers "none" only after waiting up to `patienceMs`,
 * because a fixed delay is one machine's number.
 */
async function pressAndSettle(
  page: import("@playwright/test").Page,
  key: string,
  from: string | null,
  patienceMs = 3_000,
): Promise<string | null> {
  await page.keyboard.press(key);
  const deadline = Date.now() + patienceMs;
  let now = await selectedId(page);
  while (Date.now() < deadline) {
    now = await selectedId(page);
    if (now && now !== from) return now;
    // A poll interval, not a gate: the loop returns the moment the selection moves.
    await waitFrames(page, 3);
  }
  return now;
}

/**
 * **Wait for coordinates to settle before reading them.** Measuring mid camera
 * transition makes "off screen" accidentally true.
 *
 * Stillness is judged in the page, on the frames it drew: two samples taken 150 ms
 * apart from here could both land inside one slow step and call a moving camera
 * settled, and on a fast machine each threw 150 ms away.
 */
async function settleSelectedPosition(page: import("@playwright/test").Page) {
  await waitForMapStill(page);
}

/**
 * Walks one direction until a dead end; stops the moment the notice appears, since it
 * dismisses itself during further presses.
 */
async function walkUntilDeadEnd(page: import("@playwright/test").Page, direction = "ArrowLeft") {
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press(direction);
    // A press is answered within a few drawn frames; frames are the unit, and 140 ms
    // was this machine's guess at eight of them.
    await waitFrames(page, 8);
    if ((await page.locator("[data-walk-notice]").count()) > 0) return true;
  }
  return false;
}

test.describe("ways to focus the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  });

  /**
   * **`G M` grabs the map** — the entrance to walking.
   *
   * ⚠️ Measured while this test did not exist: reaching this canvas by keyboard took
   * **30 Tab presses** (1440×900). However well the walking works, 30 presses in
   * front of it puts it out of reach of the very people it was built for — keyboard
   * users.
   *
   * The Tab count is not pinned as a cap: adding a destination to the rail correctly
   * raises it, and a test failing each time makes the next person fix the test. The
   * property to lock is **"there is a path reachable in one key"**, and that the arrow
   * keys walk at once from where it lands.
   */
  test("pressing G M from another screen focuses the map canvas, and the arrow keys walk from there", async ({ page }) => {
    await page.addInitScript((key) => window.sessionStorage.setItem(key, "1"), FIRST_RUN_STARTER_DISMISSED_KEY);
    await openMapOnApp(page, "/ko/projects/?guides=off&e2e=1");
    // The folder reopens after the page loads; until then the opening pane holds the screen.
    await waitForPageSettled(page);
    await page.locator("main").first().click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("g");
    await page.keyboard.press("m");
    await expect(page).toHaveURL(/\/ko\/topology\/?($|\?)/, { timeout: 10_000 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.activeElement?.getAttribute("data-surface-role") ?? "",
          ),
        { timeout: 10_000 },
      )
      .toBe("map-canvas");
    // Focus can land before graph props reach the canvas. Read the rendered map
    // contract instead of `__atlasMap.nodes()`: the latter is the interaction
    // instrument under test here and can be replaced during a dev remount.
    await expect
      .poll(async () => Number(await page.getByTestId("ontology-map").getAttribute("data-source-node-count")), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("map-detail-panel")).toHaveAttribute(
      "data-selected-node-id",
      /.+/,
      { timeout: 5_000 },
    );
  });
});

test.describe("map keyboard walk", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
    await openMapOnApp(page, "/ko/topology/?guides=off&e2e=1");
  });

  /**
   * Sidestepping between siblings works: domains around the project have no edges between
   * them, so siblings (same parent) are candidates.
   */
  test("siblings under one parent can be visited with the arrow keys", async ({ page }) => {
    await focusCanvas(page);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => selectedId(page), { timeout: 5_000 }).not.toBeNull();

    const seen = new Set<string>();
    for (const key of [...DIRECTIONS, ...DIRECTIONS]) {
      const id = await selectedId(page);
      if (id) seen.add(id);
      await pressAndSettle(page, key, id);
    }
    const last = await selectedId(page);
    if (last) seen.add(last);
    /*
     * A small vault has fewer places to go, so no specific node name is pinned. The
     * property locked is **visiting three or more places**.
     */
    expect(seen.size, `the arrow keys visited only ${seen.size} nodes`).toBeGreaterThanOrEqual(3);
  });

  /**
   * When there is nowhere to go, say so beside the node walked from. The notice must dismiss
   * itself and must not take focus, or arrow keys never reach the canvas.
   */
  test("at a dead end the notice appears beside the node, does not take focus and disappears by itself", async ({ page }) => {
    await focusCanvas(page);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => selectedId(page), { timeout: 5_000 }).not.toBeNull();
    expect(await walkUntilDeadEnd(page), "never reached a dead end, so this test measures nothing").toBe(true);

    // It says so, rather than staying silent.
    await expect(
      page.getByText(ko.topologyWidgets.keyboardWalk.deadEnd).first(),
      "a dead end but nothing is said",
    ).toBeVisible({ timeout: 4_000 });

    // Beside the node being walked from — "beside" can only be measured as a distance. The
    // measured toast sat in the bottom-right corner, over 500px away at 1440×900.
    const geom = await page.evaluate(() => {
      const probe = window.__atlasMap;
      const id = probe?.selection().nodeId;
      const canvas = document.querySelector('[data-surface-role="map-canvas"]');
      const notice = document.querySelector("[data-walk-notice]");
      if (!probe || !id || !canvas || !notice) return null;
      const node = probe.nodes().find((n) => n.id === id);
      if (!node) return null;
      const cbox = canvas.getBoundingClientRect();
      const nbox = notice.getBoundingClientRect();
      return {
        dx: Math.abs(nbox.x + nbox.width / 2 - (cbox.x + node.x)),
        dy: Math.abs(nbox.y + nbox.height / 2 - (cbox.y + node.y)),
      };
    });
    expect(geom, "the notice is not in the DOM and cannot be found by `data-walk-notice`").not.toBeNull();
    expect(geom!.dx, "the notice is too far horizontally from the node").toBeLessThan(280);
    expect(geom!.dy, "the notice is too far vertically from the node").toBeLessThan(200);

    // It does not take the focus, so the arrow keys still reach the canvas.
    const stillOnCanvas = await page.evaluate(
      () => document.activeElement?.getAttribute("data-surface-role") === "map-canvas",
    );
    expect(stillOnCanvas, "the notice took focus, so the arrow keys no longer reach the map").toBe(true);

    // It goes away without being pressed.
    await expect(page.locator("[data-walk-notice]")).toHaveCount(0, { timeout: 6_000 });

    // And walking still works. Going back the way we came, there is a neighbour.
    const before = await selectedId(page);
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => selectedId(page), { timeout: 4_000 })
      .not.toBe(before);
  });

  /**
   * A zoom key often lands while the camera is still following the step before it. The zoom joins that
   * move instead of ending it, so the node stepped to stays on the canvas. The keys are sent from inside
   * the page, where the moment the camera is under way can be observed rather than timed.
   */
  test("zooming in while the camera still follows a step keeps the node stepped to on the canvas", async ({ page }) => {
    // From the project every arrow finds a domain, and framing one brings the camera closer. The concept nearest the
    // centre is another in each window size, and may have no neighbour on a side, or none that moves the camera.
    await page.goto("/ko/topology/?guides=off&e2e=1&p=project%3Astorefront");
    const canvas = await focusCanvas(page);
    await expect.poll(() => selectedId(page)).toBe("project:storefront");
    await settleSelectedPosition(page);
    const stepped = await canvas.evaluate(async (element, directions) => {
      const press = (key: string) => element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      const selected = () => window.__atlasMap?.selection().nodeId ?? null;
      const from = selected();
      const underWay = () => {
        const camera = window.__atlasMap?.camera();
        const heading = window.__atlasMap?.cameraTarget?.();
        return Boolean(selected() && selected() !== from && camera && heading && Math.abs(heading.scale - camera.scale) > 0.1);
      };
      for (const key of directions) {
        press(key);
        // A step sets the camera's course as it takes the selection, so one that has not after this many drawn frames sets none.
        for (let frame = 0; frame < 120 && !underWay(); frame += 1) await new Promise(requestAnimationFrame);
        if (!underWay()) continue;
        for (let step = 0; step < 8; step += 1) press("+");
        return key;
      }
      return null;
    }, DIRECTIONS);
    expect(stepped, "no arrow from the project set the camera moving closer, so no zoom key met a running move").not.toBeNull();
    await waitForMapStill(page);

    const shown = await page.evaluate(() => {
      const probe = window.__atlasMap;
      const camera = probe?.camera();
      const node = probe?.nodes().find((n) => n.id === probe.selection().nodeId);
      return node && camera ? { id: node.id, x: node.x, y: node.y, width: camera.width, height: camera.height } : null;
    });
    expect(shown, "the arrow key selected nothing").not.toBeNull();
    const { id, x, y, width, height } = shown!;
    expect(x >= 0 && y >= 0 && x <= width && y <= height, `${id} is off the ${width}x${height} canvas at ${Math.round(x)},${Math.round(y)}`).toBe(true);
  });

  /**
   * The panel frames a selection beside the middle, so zooming about the middle pushed it outward at
   * every step until it left the canvas. The keys zoom about the selection instead.
   */
  test("zooming at rest with the keys leaves the selected node where it is on screen", async ({ page }) => {
    // At this width the list folds, so only the panel takes room and the selection sits beside the middle.
    await page.setViewportSize({ width: 1040, height: 720 });
    // The project is the middle of the map, so the panel frames it beside the middle of the canvas at any height.
    await page.goto("/ko/topology/?guides=off&e2e=1&p=project%3Astorefront");
    await focusCanvas(page);
    await expect.poll(() => selectedId(page)).toBe("project:storefront");
    await settleSelectedPosition(page);
    const selected = () =>
      page.evaluate(() => {
        const probe = window.__atlasMap;
        const camera = probe?.camera();
        const node = probe?.nodes().find((n) => n.id === probe.selection().nodeId);
        return node && camera ? { x: node.x, y: node.y, scale: camera.scale, fromMiddle: Math.hypot(node.x - camera.width / 2, node.y - camera.height / 2) } : null;
      });
    const before = (await selected())!;
    expect(before.fromMiddle, "the selection sits in the middle, so this case measures nothing").toBeGreaterThan(40);
    for (let step = 0; step < 10; step += 1) await page.keyboard.press("+");
    await settleSelectedPosition(page);
    const close = (await selected())!;
    expect(close.scale, "the keys did not zoom in").toBeGreaterThan(before.scale * 2);
    expect(Math.hypot(close.x - before.x, close.y - before.y), "the node moved on screen").toBeLessThan(2);
  });

  /**
   * A person walking by keyboard must see the node they walked to. Zoomed in, a step reaches a
   * node that was off the canvas a moment before; the camera follows it onto the canvas and
   * out from behind the panel. Asserts "visible and not covered", not "exactly centred", since
   * the camera follows only when needed.
   */
  test("a node walked to from off the canvas comes into view, clear of every panel, and its branch inside the free area", async ({ page }) => {
    // The walk starts on the project, whose neighbours a zoom leaves off the canvas. A first press instead takes
    // whichever node the opening draw has nearest the centre by then, and some sit among close neighbours only.
    await page.goto("/ko/topology/?guides=off&e2e=1&p=project%3Astorefront");
    await focusCanvas(page);
    await expect.poll(() => selectedId(page)).toBe("project:storefront");
    await settleSelectedPosition(page);

    const offCanvasIds = () =>
      page.evaluate(() => {
        const probe = window.__atlasMap;
        const canvas = document.querySelector('[data-surface-role="map-canvas"]');
        if (!probe || !canvas) return [];
        const box = canvas.getBoundingClientRect();
        return probe.nodes().filter((n) => !n.hidden && (n.x < 0 || n.y < 0 || n.x > box.width || n.y > box.height)).map((n) => n.id);
      });
    const covered: string[] = [];
    let walkedFromOffCanvas = 0;
    for (const key of DIRECTIONS) {
      // A selection frames its branch, so zoom in again before each step: the person looks close, then walks.
      for (let step = 0; step < 8; step += 1) await page.keyboard.press("+");
      await settleSelectedPosition(page);
      const offBefore = new Set(await offCanvasIds());
      const from = await selectedId(page);
      await page.keyboard.press(key);
      await settleSelectedPosition(page);
      const now = await selectedId(page);
      expect(now, `${key} found no neighbour of ${from}, so nothing was walked to`).not.toBe(from);
      if (now && offBefore.has(now)) walkedFromOffCanvas += 1;
      const hit = await page.evaluate(() => {
        const probe = window.__atlasMap;
        const id = probe?.selection().nodeId;
        const canvas = document.querySelector('[data-surface-role="map-canvas"]');
        if (!probe || !id || !canvas) return null;
        const node = probe.nodes().find((n) => n.id === id);
        if (!node) return null;
        const box = canvas.getBoundingClientRect();
        // The camera follows: the node walked to is on the canvas at all.
        if (node.x < 0 || node.y < 0 || node.x > box.width || node.y > box.height) return `${id} is off the canvas`;
        // Convert to document coordinates — `nodes()` returns canvas-local ones.
        const px = box.x + node.x;
        const py = box.y + node.y;
        for (const el of document.querySelectorAll("body *")) {
          if (el === canvas || canvas.contains(el) || el.contains(canvas)) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 40 || r.height < 40) continue;
          if (el.closest("details:not([open])")) continue;
          if (el.closest('[aria-hidden="true"]')) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || cs.display === "none") continue;
          if (Number(cs.opacity) < 0.05) continue;
          if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
            return `${id} is behind ${(el as HTMLElement).dataset.testid || el.tagName}`;
          }
        }
        return null;
      });
      if (hit) covered.push(hit);
    }
    expect(walkedFromOffCanvas, "no step reached a node off the canvas, so this case measures nothing").toBeGreaterThan(0);
    expect(covered, "the node walked to is off the canvas or covered by a panel").toEqual([]);

    // A camera transition must leave the selected branch visible beside the inspector.
    await test.step("after the camera moves, the selected branch stays inside the free area", async () => {
      const readGeometry = () =>
        page.evaluate(() => {
          const probe = window.__atlasMap;
          const canvas = document.querySelector('[data-surface-role="map-canvas"]');
          const cam = probe?.camera();
          const id = probe?.selection().nodeId;
          if (!probe || !canvas || !cam || !id) return null;
          const node = probe.nodes().find((n) => n.id === id);
          if (!node) return null;
          const box = canvas.getBoundingClientRect();
          // Free area = the canvas minus vertical panels. The spec does not import product
          // code and **re-measures from the screen** — sharing the function would stay green
          // when both are wrong together.
          let left = box.x;
          let rightEdge = box.right;
          // The selected inspector is a known product surface. Measure it by its
          // screen identity rather than importing the production marker/heuristic,
          // so deleting that wiring makes this gate turn RED.
          const selectedInspector = document.querySelector<HTMLElement>(
            '[data-testid="topology-node-popover-positioner"]',
          );
          if (selectedInspector) {
            const r = selectedInspector.getBoundingClientRect();
            const cs = getComputedStyle(selectedInspector);
            if (
              r.width >= 40 &&
              r.height >= 40 &&
              r.right > box.x &&
              r.left < box.right &&
              cs.visibility !== "hidden" &&
              cs.display !== "none" &&
              Number(cs.opacity) >= 0.05
            ) {
              if (r.x + r.width / 2 >= box.x + box.width / 2) {
                rightEdge = Math.min(rightEdge, r.x);
              } else {
                left = Math.max(left, r.right);
              }
            }
          }
          for (const el of document.querySelectorAll("body *")) {
            if (el === canvas || canvas.contains(el) || el.contains(canvas)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 40 || r.height < 40) continue;
            if (r.right <= box.x || r.left >= box.right) continue;
            if (el.closest("details:not([open])") || el.closest('[aria-hidden="true"]')) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) < 0.05) continue;
            const tall = r.height >= box.height * 0.6;
            const wide = r.width >= box.width * 0.6;
            if (!tall || wide) continue;
            if (r.x + r.width / 2 >= box.x + box.width / 2) rightEdge = Math.min(rightEdge, r.x);
            else left = Math.max(left, r.right);
          }
          return {
            camX: cam.x,
            camY: cam.y,
            boxX: box.x,
            nodeDocX: box.x + node.x,
            freeLeft: left - box.x,
            freeRight: rightEdge - box.x,
            canvasHeight: box.height,
            name: probe.labels().find((label) => label.nodeId === id) ?? null,
          };
        });

      let landed: Awaited<ReturnType<typeof readGeometry>> = null;
      for (const key of [...DIRECTIONS, ...DIRECTIONS, ...DIRECTIONS]) {
        const before = await readGeometry();
        await page.keyboard.press(key);
        await settleSelectedPosition(page);
        const after = await readGeometry();
        if (!before || !after) continue;
        const cameraMoved = Math.hypot(after.camX - before.camX, after.camY - before.camY) > 2;
        if (cameraMoved) {
          landed = after;
          break;
        }
      }
      expect(landed, "never triggered a camera transition").not.toBeNull();
      // Selection may make only a small nudge; its drawn name and mark must clear the inspector.
      expect(landed!.name, "the selected branch keeps a drawn name").not.toBeNull();
      expect(landed!.name!.minX, "the selected name clears the left obstruction").toBeGreaterThanOrEqual(landed!.freeLeft - 1);
      expect(landed!.name!.maxX, "the selected name clears the right inspector").toBeLessThanOrEqual(landed!.freeRight + 1);
      expect(landed!.name!.minY, "the selected name stays on the canvas").toBeGreaterThanOrEqual(0);
      expect(landed!.name!.maxY, "the selected name stays on the canvas").toBeLessThanOrEqual(landed!.canvasHeight);
      expect(landed!.nodeDocX - landed!.boxX, "the selected mark clears the left obstruction").toBeGreaterThanOrEqual(landed!.freeLeft);
      expect(landed!.nodeDocX - landed!.boxX, "the selected mark clears the right inspector").toBeLessThanOrEqual(landed!.freeRight);
    });
  });

  /**
   * Without focus on the canvas the keys are not ours — the map reacting to arrow
   * keys pressed elsewhere is stealing someone else's input.
   */
  test("without focus on the canvas, the arrow keys do not move the map", async ({ page }) => {
    await focusCanvas(page);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => selectedId(page), { timeout: 5_000 }).not.toBeNull();
    const pinned = await selectedId(page);

    // Move focus off the canvas.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.locator("body").press("ArrowUp");
    await page.locator("body").press("ArrowDown");
    // An **absence**: nothing positive marks "these presses did nothing", so the wait is
    // an opportunity for a move to happen, counted in drawn frames.
    await waitFrames(page, 30);
    expect(await selectedId(page), "the map moved without focus").toBe(pinned);
  });
});
