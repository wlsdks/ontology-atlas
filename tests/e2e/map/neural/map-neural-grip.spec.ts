import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForDomeEntered, waitForMapStill, waitFrames } from "../../settle";

/**
 * Rotation and panning look the same on screen, so read `__atlasMap` (`?e2e=1`): rotation changes
 * `dome().yaw` and leaves the camera, panning does the reverse. Both places are measured.
 */

/** This frame's camera and dome attitude — both axes read at once. */
async function readPose(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const m = (
      window as unknown as {
        __atlasMap?: {
          camera: () => { x: number; y: number; scale: number } | null;
          dome: () => { yaw: number; pitch: number } | null;
        };
      }
    ).__atlasMap;
    const camera = m?.camera() ?? null;
    const dome = m?.dome() ?? null;
    return camera && dome ? { camX: camera.x, camY: camera.y, yaw: dome.yaw, pitch: dome.pitch } : null;
  });
}

/**
 * The rectangle the dome occupies on screen (canvas coordinates), derived from the
 * drawn nodes. Writing "roughly here is inside" as a constant makes the test
 * silently click the wrong place the day the layout changes.
 */
async function domeScreenBox(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const m = (
      window as unknown as {
        __atlasMap?: { nodes: () => Array<{ hidden: boolean; x: number; y: number; radius: number }> };
      }
    ).__atlasMap;
    const box = document.querySelector('[data-testid="ontology-map-canvas"]')?.getBoundingClientRect();
    const nodes = (m?.nodes() ?? []).filter((n) => !n.hidden);
    if (!box || nodes.length === 0) return null;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    /*
     * The inside point is the bbox centre moved to the nearest empty spot: a pointerdown on a node is a
     * node drag, not an orbit. Spiral out until nothing is within its disc plus a margin.
     */
    const clear = (x: number, y: number) => nodes.every((n) => Math.hypot(n.x - x, n.y - y) > n.radius + 10);
    let insideX = cx;
    let insideY = cy;
    search: for (let ring = 0; ring < 40; ring += 1) {
      for (let a = 0; a < 12; a += 1) {
        const x = cx + Math.cos((a / 12) * Math.PI * 2) * ring * 6;
        const y = cy + Math.sin((a / 12) * Math.PI * 2) * ring * 6;
        if (clear(x, y)) {
          insideX = x;
          insideY = y;
          break search;
        }
      }
    }
    return {
      left: box.left,
      top: box.top,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
      insideX,
      insideY,
    };
  });
}

/**
 * A point on the bare canvas well outside the grip ellipse (the one inscribed in the drawn
 * nodes' bbox): chrome panels cover parts of the canvas and would take the pointer instead.
 */
async function outsidePoint(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const m = (
      window as unknown as { __atlasMap?: { nodes: () => Array<{ hidden: boolean; x: number; y: number }> } }
    ).__atlasMap;
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]');
    const rect = canvas?.getBoundingClientRect();
    const nodes = (m?.nodes() ?? []).filter((n) => !n.hidden);
    if (!canvas || !rect || nodes.length === 0) return null;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const halfW = (Math.max(...xs) - Math.min(...xs)) / 2;
    const halfH = (Math.max(...ys) - Math.min(...ys)) / 2;
    for (let y = 24; y < rect.height - 24; y += 16) {
      for (let x = 24; x < rect.width - 24; x += 16) {
        const nx = (x - cx) / (halfW * 1.3);
        const ny = (y - cy) / (halfH * 1.3);
        if (nx * nx + ny * ny <= 1) continue;
        if (nodes.some((n) => Math.hypot(n.x - x, n.y - y) < 40)) continue;
        // Room for the pan drag's 112 x 72 px path on bare canvas.
        const path = [0, 0.5, 1].map((t) => document.elementFromPoint(rect.left + x + 112 * t, rect.top + y + 72 * t));
        if (path.every((el) => el === canvas)) return { x: rect.left + x, y: rect.top + y };
      }
    }
    return null;
  });
}

test("Neural: dragging inside the dome rotates it, and dragging the black area outside pans the map", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await page.addInitScript(() => {
    // Neural is opt-in and its choice lives in localStorage (`map-view-preferences`).
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    window.localStorage.setItem("atlas.appearance.map-arrangement", "coupling");
  });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  // Measure after assembly and the entry sweep both finish — while the sweep is
  // alive the drawn attitude keeps moving and cannot be told apart from what the
  // drag changed. Both have clocks the dome advances itself, so the dome is asked
  // whether it has arrived rather than told how long that takes here.
  await waitForDomeEntered(page);

  const box = await domeScreenBox(page);
  expect(box, "no 3D node could be read, so the instrument is spinning idle").not.toBeNull();

  const outside = await outsidePoint(page);
  expect(outside, "the dome fills the bare canvas so there is no outside, and the test cannot hold").not.toBeNull();
  const { x: outsideX, y: outsideY } = outside!;

  /* ── ① Drag outside the dome = camera pan ──────────────────────────────── */
  // Read the drag baseline after the pointer arrives.
  await page.mouse.move(outsideX, outsideY);
  await waitForMapStill(page, { what: "dome" });
  const before1 = await readPose(page);
  expect(before1).not.toBeNull();
  await page.mouse.move(outsideX, outsideY);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    await page.mouse.move(outsideX + i * 14, outsideY + i * 9);
    // One drawn frame between moves: a drag is delivered in frames, and 16 ms is
    // this machine's guess at one.
    await waitFrames(page, 1);
  }
  await page.mouse.up();
  // The release hands the pan to its inertia; read where it comes to rest.
  await waitForMapStill(page, { what: "camera" });
  const after1 = await readPose(page);
  expect(after1).not.toBeNull();

  expect(
    Math.hypot(after1!.camX - before1!.camX, after1!.camY - before1!.camY),
    "dragging outside the dome did not move the map, the defect this test exists for",
  ).toBeGreaterThan(20);
  expect(
    Math.abs(after1!.yaw - before1!.yaw),
    "dragging outside the dome rotated it; outside must pan",
  ).toBeLessThan(0.02);

  /* ── ② Drag inside the dome = orbit rotation ───────────────────────────── */
  /*
   * **Re-measure the dome's position.** ① moved the map, so an "inside" coordinate
   * computed before it may now be outside — which is exactly why the first version
   * went red with "it did not rotate". A textbook own goal: the test forgetting the
   * state it created itself.
   */
  const box2 = await domeScreenBox(page);
  expect(box2, "the dome left the screen after the pan, so the movement in step 1 is too large").not.toBeNull();
  const b2 = box2!;
  const insideX2 = b2.left + b2.insideX;
  const insideY2 = b2.top + b2.insideY;
  const before2 = await readPose(page);
  await page.mouse.move(insideX2, insideY2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    await page.mouse.move(insideX2 + i * 14, insideY2);
    await waitFrames(page, 1);
  }
  await page.mouse.up();
  /*
   * The orbit keeps closing its remaining gap after velocity reaches zero
   * (`yawSnap`), and Neural never turns by itself, so the pose really does come to
   * rest. The camera lands separately: the pan bounds follow the turning cloud's
   * drawn box, so a camera ① left near their edge is pulled while the dome turns and
   * springs back to its unchanged target after the dome rests. Read both landings.
   */
  await waitForMapStill(page, { what: "dome" });
  await waitForMapStill(page, { what: "camera" });
  const after2 = await readPose(page);

  expect(
    Math.abs(after2!.yaw - before2!.yaw),
    "dragging inside the dome did not rotate it; inside must rotate",
  ).toBeGreaterThan(0.1);
  expect(
    Math.hypot(after2!.camX - before2!.camX, after2!.camY - before2!.camY),
    "dragging inside the dome moved the map along; inside must only rotate",
  ).toBeLessThan(1);
});

test("Neural: the cursor names two zones (grab over the dome, move outside)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await page.addInitScript(() => {
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    window.localStorage.setItem("atlas.appearance.map-arrangement", "coupling");
  });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await waitForDomeEntered(page);

  const box = await domeScreenBox(page);
  expect(box, "no 3D node could be read, so the instrument is spinning idle").not.toBeNull();
  const cursor = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-testid="ontology-map-canvas"]') as HTMLElement | null;
      return el ? getComputedStyle(el).cursor : null;
    });

  /*
   * A rule with no cursor is discoverable only by dragging — the "drag-only
   * discovery" this repository forbids. So the cursor is part of the contract.
   */
  const outside = await outsidePoint(page);
  expect(outside, "the dome fills the bare canvas so there is no outside, and the test cannot hold").not.toBeNull();
  await page.mouse.move(outside!.x, outside!.y);
  await expect.poll(cursor, { message: "there is no indication outside the dome that it can be moved" }).toBe("move");

  // Pick empty space between the rings, avoiding node discs — over a node the node's
  // cursor wins (a separate contract; measuring it here blurs what is being
  // measured).
  const gap = await page.evaluate(() => {
    const m = (
      window as unknown as { __atlasMap?: { nodes: () => Array<{ hidden: boolean; x: number; y: number }> } }
    ).__atlasMap;
    const el = document.querySelector('[data-testid="ontology-map-canvas"]');
    const rect = el?.getBoundingClientRect();
    const nodes = (m?.nodes() ?? []).filter((n) => !n.hidden);
    if (!rect || nodes.length === 0) return null;
    const cx = (Math.min(...nodes.map((n) => n.x)) + Math.max(...nodes.map((n) => n.x))) / 2;
    const cy = (Math.min(...nodes.map((n) => n.y)) + Math.max(...nodes.map((n) => n.y))) / 2;
    // The first point within half the distance to the farthest node that is at least
    // 24px from every node.
    for (let r = 0; r < 160; r += 8) {
      for (let a = 0; a < 360; a += 15) {
        const x = cx + Math.cos((a * Math.PI) / 180) * r;
        const y = cy + Math.sin((a * Math.PI) / 180) * r;
        if (nodes.every((n) => Math.hypot(n.x - x, n.y - y) > 24)) {
          return { px: rect.left + x, py: rect.top + y };
        }
      }
    }
    return null;
  });
  expect(gap, "found no empty spot inside the dome that avoids the nodes").not.toBeNull();
  await page.mouse.move(gap!.px, gap!.py);
  await expect.poll(cursor, { message: "there is no indication over the dome that it can be grabbed and rotated" }).toBe("grab");
});
