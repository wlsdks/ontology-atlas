import type { Locator, Page } from "@playwright/test";

/**
 * **Wait for the condition, not the clock.**
 *
 * `.claude/rules/testing.md` (the timing rule) forbids a fixed sleep that
 * gates an assertion: `waitForTimeout(2500)` asserts how fast this machine is, so
 * a slow machine reads a moving screen and a fast one throws the difference away.
 * Every wait here returns the moment the screen stops changing, which costs
 * nothing when it already had and still passes when it has not.
 *
 * The map's canvas has no DOM, so its stillness is read from the `__atlasMap`
 * probe (`atlas-map-probe.ts`) that every `?e2e=1` page already attaches — the
 * same values the frame actually drew. The DOM waits read the browser's own
 * animation registry (`Element.getAnimations`) rather than guessing a duration
 * out of a token.
 *
 * ## Why "N repeated frames" is a condition and not a disguised sleep
 *
 * A spring is still when its value stops changing, and a value that has not
 * changed for one frame may simply be crossing zero velocity. `STILL_FRAMES`
 * consecutive identical samples is the observable — it is counted in frames the
 * page actually rendered, so it stretches with the machine instead of racing it,
 * and it returns as soon as the motion ends rather than after a budget.
 */

/** Consecutive identical animation frames that make a value "still". */
const STILL_FRAMES = 8;

/** Every wait is a hang detector, never a budget: generous, never asserted about. */
const HANG_TIMEOUT_MS = 30_000;

/** Distinct storage per call site, so two waits in one test never share a counter. */
let stillKeySeed = 0;

type MapStillness =
  /** Camera spring only — pan, zoom, fit, focus framing. */
  | "camera"
  /**
   * Camera plus every drawn node's coordinate and appear fade — physics, expansion, auto-arrange,
   * and a first open's assembly, which on Flat fades marks and names in where they stand.
   */
  | "layout"
  /** Neural's dome pose, its inertia and its assembly ramp. */
  | "dome";

export interface MapStillOptions {
  /** Which of the map's motions must stop. Default `"layout"`. */
  what?: MapStillness;
  /** Consecutive identical frames required. Default {@link STILL_FRAMES}. */
  frames?: number;
  /** Hang ceiling, not a budget. */
  timeout?: number;
}

/**
 * Resolve once {@link STILL_FRAMES} consecutive page frames read the same camera /
 * layout / pose from the probe. The predicate runs **in the page** on animation
 * frames, so a settle costs one round trip rather than one per sample.
 */
export async function waitForMapStill(page: Page, options: MapStillOptions = {}): Promise<void> {
  const { what = "layout", frames = STILL_FRAMES, timeout = HANG_TIMEOUT_MS } = options;
  const key = `still-${(stillKeySeed += 1)}`;
  await page.waitForFunction(
    (argument: { what: string; frames: number; key: string }) => {
      type ProbeNode = { id: string; x: number; y: number; hidden: boolean; appear?: number };
      type Probe = {
        camera?: () => { x: number; y: number; scale: number; width: number; height: number } | null;
        cameraTarget?: () => { x: number; y: number; scale: number };
        nodes?: () => ProbeNode[];
        dialMotionSettled?: () => boolean;
        dome?: () => {
          yaw: number;
          pitch: number;
          ramp: number;
          poseTween: boolean;
          orbiting: boolean;
          settling: boolean;
        } | null;
      };
      const probe = (window as unknown as { __atlasMap?: Probe }).__atlasMap;
      if (!probe) return false;
      /** Tenths of a pixel: below the width of the thinnest thing the map draws. */
      const tenth = (value: number) => Math.round(value * 10);
      /** An 8-bit ink step: a fade changing by less draws the same pixels. */
      const inkStep = (value: number) => Math.round(value * 255);
      let signature = "";
      let settling = false;
      if (argument.what === "camera" || argument.what === "layout") {
        const camera = probe.camera?.() ?? null;
        if (!camera || camera.width <= 0) return false;
        signature = `${tenth(camera.x)},${tenth(camera.y)},${Math.round(camera.scale * 1e4)}`;
        const target = argument.what === "camera" ? probe.cameraTarget?.() : null;
        if (target) {
          signature += `>${tenth(target.x)},${tenth(target.y)},${Math.round(target.scale * 1e4)}`;
          settling = Math.hypot(camera.x - target.x, camera.y - target.y) >= 0.5 || Math.abs(camera.scale - target.scale) >= 1e-4;
        }
      }
      if (argument.what === "layout") {
        if (probe.dialMotionSettled?.() === false) settling = true;
        const nodes = probe.nodes?.() ?? [];
        if (nodes.length === 0) return false;
        // A first open's assembly on Flat fades marks in without moving them, and a name waits for
        // its mark to land: read by coordinates alone, the map looked still with no capability named.
        signature += `|${nodes
          .filter((node) => !node.hidden)
          .map((node) => `${node.id}:${tenth(node.x)},${tenth(node.y)},${inkStep(node.appear ?? 1)}`)
          .join(",")}`;
      }
      if (argument.what === "dome") {
        const dome = probe.dome?.() ?? null;
        if (!dome) return false;
        // A pose tween or live inertia is motion regardless of how small this
        // frame's step was, so they are part of the signature rather than a
        // separate early return: the counter resets while either is live.
        signature = `${Math.round(dome.yaw * 1e3)},${Math.round(dome.pitch * 1e3)},${Math.round(
          dome.ramp * 1e3,
        )},${dome.poseTween},${dome.orbiting}`;
        settling = dome.settling;
      }
      const store = ((window as unknown as { __atlasStill?: Record<string, { signature: string; count: number }> })
        .__atlasStill ??= {});
      const seen = store[argument.key];
      if (settling || !seen || seen.signature !== signature) {
        store[argument.key] = { signature, count: 1 };
        return false;
      }
      seen.count += 1;
      return seen.count >= argument.frames;
    },
    { what, frames, key },
    { polling: "raf", timeout },
  );
}

/**
 * Resolve once the map's probe is attached and has drawn at least one node.
 *
 * The probe only exists on `?e2e=1` pages and only after the first frame, so this
 * is the honest "the map is up" condition — `toBeVisible()` on the canvas passes
 * while it is still empty.
 */
async function waitForMapReady(page: Page, timeout = HANG_TIMEOUT_MS): Promise<void> {
  await page.waitForFunction(
    () => {
      const probe = (window as unknown as { __atlasMap?: { nodes?: () => unknown[] } }).__atlasMap;
      const nodes = probe?.nodes?.();
      return Array.isArray(nodes) && nodes.length > 0;
    },
    undefined,
    { polling: "raf", timeout },
  );
}

/** The map is up **and** has stopped moving — the usual state a spec wants to measure. */
export async function waitForMapSettled(page: Page, options: MapStillOptions = {}): Promise<void> {
  await waitForMapReady(page, options.timeout);
  await waitForMapStill(page, options);
}

/**
 * Infinite and scroll-driven animations are skipped because they never finish; ambient ones that
 * also move layout are caught by `waitForBoxStill` instead.
 */
export async function waitForAnimationsDone(locator: Locator, timeout = HANG_TIMEOUT_MS): Promise<void> {
  await locator.evaluate(
    (element, hang) =>
      new Promise<void>((resolve, reject) => {
        const deadline = performance.now() + hang;
        const check = () => {
          const running = element
            .getAnimations({ subtree: true })
            .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
            // A scroll-driven animation runs on a scroll timeline, not the clock: it is
            // "running" for as long as the page exists and ends only when scrolled.
            .filter((animation) => !animation.timeline || animation.timeline instanceof DocumentTimeline)
            .some((animation) => animation.playState === "running");
          if (!running) {
            resolve();
            return;
          }
          if (performance.now() > deadline) {
            reject(new Error("animations still running"));
            return;
          }
          requestAnimationFrame(check);
        };
        check();
      }),
    timeout,
  );
}

/**
 * Resolve once `locator`'s box has been identical for {@link STILL_FRAMES} frames.
 *
 * For a surface that slides, grows or reflows into place with no single animation
 * to await — a sheet re-laying out, a grid reflowing after a resize.
 */
export async function waitForBoxStill(
  locator: Locator,
  options: { frames?: number; timeout?: number } = {},
): Promise<void> {
  const { frames = STILL_FRAMES, timeout = HANG_TIMEOUT_MS } = options;
  await locator.evaluate(
    (element, argument) =>
      new Promise<void>((resolve, reject) => {
        const deadline = performance.now() + argument.hang;
        let previous = "";
        let repeats = 0;
        const check = () => {
          const box = element.getBoundingClientRect();
          const signature = [box.x, box.y, box.width, box.height]
            .map((value) => Math.round(value * 10))
            .join(",");
          repeats = signature === previous ? repeats + 1 : 1;
          previous = signature;
          if (repeats >= argument.frames) {
            resolve();
            return;
          }
          if (performance.now() > deadline) {
            reject(new Error("box never stopped moving"));
            return;
          }
          requestAnimationFrame(check);
        };
        check();
      }),
    { frames, hang: timeout },
  );
}

/**
 * Resolve after `count` animation frames have been painted.
 *
 * For the handful of places where the condition genuinely is "the next frame or
 * two" — a value the loop writes once per frame, read after the frame that writes
 * it. Frames are the engine's unit; milliseconds are the machine's.
 */
export async function waitFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let remaining = frames;
        const step = () => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

/**
 * Resolve once Neural's dome has assembled, swept in **and** settled its layout.
 *
 * The two have separate clocks — the sweep outlives the assembly by 380 ms
 * (`model/dome-view/`) — so "arrived" is both flags, and while the sweep is alive
 * the drawn attitude keeps moving and cannot be told apart from what a drag changed.
 * The pose is not required to be *still*: the dome arrives armed to spin.
 */
export async function waitForDomeEntered(page: Page, timeout = HANG_TIMEOUT_MS): Promise<void> {
  await page.waitForFunction(
    () => {
      const dome = (
        window as unknown as { __atlasMap?: { dome?: () => { ramp: number; entryArmed: boolean; settling: boolean } | null } }
      ).__atlasMap?.dome?.();
      return dome !== null && dome !== undefined && dome.ramp >= 1 && !dome.entryArmed && !dome.settling;
    },
    undefined,
    { polling: "raf", timeout },
  );
}

/**
 * Resolve once the 3D tree is drawn and at rest: `data-tree-ready`, and neither its drawn-frame
 * count nor its pose has changed for {@link STILL_FRAMES} page frames (`window.__atlasTree`,
 * `?e2e=1`). The tree draws no frame at rest, so a growing, flying or coasting tree resets the
 * count and a resting one reads as still at once; its list mirror is written by then.
 */
export async function waitForTreeStill(page: Page, options: { frames?: number; timeout?: number } = {}): Promise<void> {
  const { frames = STILL_FRAMES, timeout = HANG_TIMEOUT_MS } = options;
  const key = `tree-still-${(stillKeySeed += 1)}`;
  await page.waitForFunction(
    (argument: { frames: number; key: string }) => {
      if (document.querySelector<HTMLElement>('[data-testid="tree-map"]')?.dataset.treeReady !== "true") return false;
      const tree = window.__atlasTree;
      if (!tree) return false;
      const pose = tree.pose();
      const signature = `${tree.frames()}|${[pose.yaw, pose.pitch, pose.zoom, pose.panX, pose.panY].map((v) => Math.round(v * 1e4)).join(",")}`;
      const store = ((window as unknown as { __atlasStill?: Record<string, { signature: string; count: number }> })
        .__atlasStill ??= {});
      const seen = store[argument.key];
      if (!seen || seen.signature !== signature) {
        store[argument.key] = { signature, count: 1 };
        return false;
      }
      seen.count += 1;
      return seen.count >= argument.frames;
    },
    { frames, key },
    { polling: "raf", timeout },
  );
}

/**
 * Resolve once nothing has been added to, removed from or re-texted in the document for
 * {@link STILL_FRAMES} consecutive frames.
 *
 * For the moment a freshly loaded route has finished filling in — hydration swapping the
 * server's markup, a sample or vault read landing, a list growing — where no single
 * element or animation marks the end. Attribute changes are ignored on purpose: a canvas
 * that writes its frame stats to a `data-*` attribute every frame would
 * otherwise never read as quiet, and those writes change no structure or text.
 */
export async function waitForDomQuiet(
  page: Page,
  options: { frames?: number; timeout?: number } = {},
): Promise<void> {
  const { frames = STILL_FRAMES, timeout = HANG_TIMEOUT_MS } = options;
  await page.evaluate(
    (argument) =>
      new Promise<void>((resolve, reject) => {
        const deadline = performance.now() + argument.hang;
        let quiet = 0;
        const observer = new MutationObserver(() => {
          quiet = 0;
        });
        observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
        const check = () => {
          quiet += 1;
          if (quiet > argument.frames) {
            observer.disconnect();
            resolve();
            return;
          }
          if (performance.now() > deadline) {
            observer.disconnect();
            reject(new Error("the document never stopped changing"));
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
    { frames, hang: timeout },
  );
}

/**
 * Resolve once a freshly loaded route has arrived: the document and its fonts have
 * loaded, nothing on it is `aria-busy`, the markup has stopped filling in
 * ({@link waitForDomQuiet}), no finite
 * animation is running, `main` holds its box, and — on an `?e2e=1` map page, where the
 * probe exists — the map has stopped moving.
 *
 * The route-sweep specs (axe, contrast, word-break, cursor) measure the DOM of whatever
 * screen a route lands on, so "arrived" is the DOM's stillness, not a guess at how long
 * a map's physics takes to converge on one machine.
 */
export async function waitForPageSettled(page: Page, timeout = HANG_TIMEOUT_MS): Promise<void> {
  await page.waitForLoadState("load", { timeout });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // A loading view (a route's Suspense fallback) says so with
  // `aria-busy`, and it can hold still for longer than the quiet window while it reads. One that is
  // not rendered loads nothing on screen: a website app address keeps the app's boot frame in its
  // hidden face.
  const notBusy = () =>
    page.waitForFunction(() => ![...document.querySelectorAll('[aria-busy="true"]')].some((view) => view.checkVisibility()), undefined, {
      polling: "raf",
      timeout,
    });
  await notBusy();
  await waitForDomQuiet(page, { timeout });
  await notBusy();
  // `html`, not `body`: a route change's view transition animates pseudo-elements of the root.
  await waitForAnimationsDone(page.locator("html"), timeout);
  const main = page.locator("main").first();
  if ((await main.count()) > 0) await waitForBoxStill(main, { timeout });
  if (await page.evaluate(() => "__atlasMap" in window)) await waitForMapStill(page, { timeout });
}

/**
 * Resolve once the pixels of the canvas `locator` points at have been identical for
 * {@link STILL_FRAMES} consecutive animation frames.
 *
 * For a paint that ramps on its own clock and exposes no value to read — the path
 * lens sinking the names off the path, a board redrawing after it re-read its room.
 * The pixels are hashed **in the page**, so no image crosses the protocol, and a
 * loop that stops painting at rest (the map's idle gate) reads as still at once.
 */
export async function waitForCanvasStill(
  locator: Locator,
  options: { frames?: number; timeout?: number } = {},
): Promise<void> {
  const { frames = STILL_FRAMES, timeout = HANG_TIMEOUT_MS } = options;
  await locator.evaluate(
    (element, argument) =>
      new Promise<void>((resolve, reject) => {
        const canvas = element instanceof HTMLCanvasElement ? element : element.querySelector("canvas");
        const deadline = performance.now() + argument.hang;
        let previous = "";
        let repeats = 0;
        const check = () => {
          let signature = "none";
          const context = canvas && canvas.width > 0 && canvas.height > 0 ? canvas.getContext("2d") : null;
          if (canvas && context) {
            const words = new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
            // FNV-1a over every pixel: one changed pixel changes the signature.
            let hash = 0x811c9dc5;
            for (let i = 0; i < words.length; i += 1) hash = Math.imul(hash ^ words[i]!, 0x01000193);
            signature = `${canvas.width}x${canvas.height}:${hash >>> 0}`;
          }
          repeats = signature === previous ? repeats + 1 : 1;
          previous = signature;
          if (signature !== "none" && repeats >= argument.frames) {
            resolve();
            return;
          }
          if (performance.now() > deadline) {
            reject(new Error("canvas never stopped changing"));
            return;
          }
          requestAnimationFrame(check);
        };
        check();
      }),
    { frames, hang: timeout },
  );
}
