import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";

/**
 * Under Reduce Motion a style change lands on its final value in the frame it happens, and its
 * `transitionend` still arrives: each probe changes one property inside an animation frame, then
 * reads what that frame computes and lays out, and every frame after it until the end event.
 */

type Probe = { name: string; transition: string; property: string; from: string; to: string };

const PROBES: readonly Probe[] = [
  // No transition of its own: the kill rule alone makes `transition-property: all` move it.
  { name: "an undeclared min-height (a page's <main> growing)", transition: "", property: "min-height", from: "0px", to: "115px" },
  { name: "a declared opacity fade", transition: "opacity var(--motion-base) var(--motion-ease)", property: "opacity", from: "0", to: "1" },
  { name: "a declared travel", transition: "transform var(--motion-base) var(--motion-ease)", property: "transform", from: "translateY(0px)", to: "translateY(115px)" },
  { name: "a declared width reflow", transition: "width var(--motion-base) var(--motion-ease)", property: "width", from: "40px", to: "200px" },
  { name: "a declared hide", transition: "visibility var(--motion-base)", property: "visibility", from: "visible", to: "hidden" },
];

type Reading = {
  /** The computed value before the change. */
  before: string;
  /** The computed value in the frame the change happened, after the change. */
  changeFrame: string;
  /** The computed value in each later frame until the end event, and one more. */
  laterFrames: string[];
  /** The value once the transition has ended: the one every frame should show. */
  settled: string;
  /** `transitionend` events: the code that waits on one must still get it. */
  ends: number;
  /** Border-box height each frame's ResizeObserver reported after layout, tagged with that frame. */
  laidOut: Array<{ frame: number; height: number }>;
};

/** Hang ceiling in frames, not a budget: a 0.01 ms transition ends within two. */
const HANG_FRAMES = 120;

test.describe("Reduce Motion: a style change paints its final value in the first frame", () => {
  // One page measures every probe: each builds, changes and removes its own element.
  test("each probe draws no frame of the old value and still sends transitionend", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installDesktopRailRuntime(page);
    await page.goto("/en/?guides=off");
    await expect(page.locator("main").first()).toBeVisible();
    // The kill rule is in force: without it this test would measure nothing.
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).transitionDuration))
      .toBe("1e-05s");
    for (const probe of PROBES) {
      await test.step(probe.name, async () => {
        const reading = await page.evaluate(
          async ({ probe, hangFrames }): Promise<Reading> => {
            const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
            const element = document.createElement("div");
            element.style.cssText = "position:fixed;left:8px;top:8px;width:40px;height:40px;z-index:2147483647;background:currentColor;pointer-events:none";
            if (probe.transition) element.style.transition = probe.transition;
            element.style.setProperty(probe.property, probe.from);
            document.body.append(element);
            // Two frames so the element has a drawn before-change style; a fresh element starts no transition.
            await frame();
            await frame();

            let frameIndex = -1;
            const laidOut: Reading["laidOut"] = [];
            const observer = new ResizeObserver((entries) => {
              const box = entries[0]?.borderBoxSize[0];
              if (box && frameIndex >= 0) laidOut.push({ frame: frameIndex, height: Math.round(box.blockSize) });
            });
            observer.observe(element);
            await frame();
            await frame();

            let ends = 0;
            element.addEventListener("transitionend", () => {
              ends += 1;
            });
            await frame();
            const before = getComputedStyle(element).getPropertyValue(probe.property);
            // Still inside this frame's animation-frame callbacks: style, layout and paint come after.
            frameIndex = 0;
            element.style.setProperty(probe.property, probe.to);
            const changeFrame = getComputedStyle(element).getPropertyValue(probe.property);

            const laterFrames: string[] = [];
            for (let waited = 0; waited < hangFrames && (ends === 0 || laterFrames.length < 2); waited += 1) {
              await frame();
              frameIndex += 1;
              laterFrames.push(getComputedStyle(element).getPropertyValue(probe.property));
            }
            const settled = getComputedStyle(element).getPropertyValue(probe.property);
            observer.disconnect();
            element.remove();
            return { before, changeFrame, laterFrames, settled, ends, laidOut };
          },
          { probe, hangFrames: HANG_FRAMES },
        );

        expect(reading.settled, "the property never left its old value").not.toBe(reading.before);
        if (probe.property === "min-height") {
          // Layout is the frame's own record of what it drew: the first size after the change is the new one, in frame 0.
          expect(reading.laidOut[0], "the frame of the change laid out the old height").toEqual({ frame: 0, height: 115 });
        }
        expect(reading.changeFrame, "the frame of the change painted the old value").toBe(reading.settled);
        expect(reading.laterFrames.every((value) => value === reading.settled), `a later frame left the final value: ${reading.laterFrames.join(" → ")}`).toBe(true);
        expect(reading.ends, "transitionend did not arrive: code waiting on it would hang").toBeGreaterThan(0);
      });
    }
  });
});
