import { expect, test } from "@playwright/test";
import { seedFirstRunSeen } from "../first-run-seed";
import { waitFrames } from "../settle";
import { installFrameProbe, readFrameProbe, scrollHostTo } from "./download-frame-probe";

/** Reduced motion is fully still; with scripting off every section's text is visible. */
test.describe("download — still", () => {
  test("under reduced motion nothing animates and no frame loop starts", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seedFirstRunSeen(page);
    await installFrameProbe(page);
    /* Sampling getAnimations() misses a transition that starts and ends between samples, such as a layout that changes on hydration. */
    await page.addInitScript(() => {
      const runs: string[] = [];
      (window as unknown as { __transitionRuns: string[] }).__transitionRuns = runs;
      addEventListener(
        "transitionrun",
        (event) => {
          if (/color/i.test(event.propertyName)) return;
          const target = event.target as Element;
          runs.push(`${event.propertyName} on ${target.closest("[data-testid]")?.getAttribute("data-testid") ?? target.tagName}`);
        },
        true,
      );
    });
    await page.goto("/en/overview/?guides=off", { waitUntil: "load" });
    await expect(page.getByTestId("gateway-hero")).toBeVisible();

    const animationsSeen: string[] = [];
    const height = await page.evaluate(() => document.querySelector("main")!.scrollHeight);
    for (let top = 0; top <= height; top += 600) {
      await scrollHostTo(page, top);
      await waitFrames(page, 3);
      animationsSeen.push(
        ...(await page.evaluate(() =>
          document
            .getAnimations()
            // A control's colour settling to its selected state is not motion.
            .filter((a) => !(a instanceof CSSTransition && /color/i.test(a.transitionProperty)))
            .map((a) => (a as CSSAnimation).animationName || (a as CSSTransition).transitionProperty || "script"),
        )),
      );
    }
    await scrollHostTo(page, "bottom");
    await waitFrames(page, 3);
    expect(animationsSeen, "an animation exists under reduced motion").toEqual([]);
    const transitionRuns = await page.evaluate(() => (window as unknown as { __transitionRuns: string[] }).__transitionRuns);
    expect([...new Set(transitionRuns)], "a property other than colour transitioned under reduced motion").toEqual([]);

    const probe = await readFrameProbe(page);
    expect(probe.hero, "the hero draws on a canvas, which it no longer has").toBe(0);
  });

  test.describe("with scripting off", () => {
    test.use({ javaScriptEnabled: false });

    test("the headline and every section's text are visible", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/en/overview/", { waitUntil: "load" });
      const h1 = page.locator("h1");
      await expect(h1).toBeVisible();
      const hidden = await h1.evaluate(
        (el) => [...el.querySelectorAll("*")].filter((n) => getComputedStyle(n).visibility === "hidden").length,
      );
      expect(hidden, "part of the headline is hidden without a script").toBe(0);
      // Both sections, Codebase then the organization folder, each with a described picture and its caption.
      const doors = page.getByTestId("gateway-doors").locator(":scope > section");
      await expect(doors).toHaveCount(2);
      await expect(doors.nth(0)).toHaveAttribute("data-testid", "gateway-door-code");
      for (const door of await doors.all()) {
        // The door's own picture is its end state; the before picture the motion starts from stays hidden.
        const picture = door.locator(".gateway-door-picture > img");
        await expect(picture).toBeVisible();
        await expect(picture).toHaveAttribute("alt", /\S/);
        await expect(door.locator(".door-motion-layers")).toBeHidden();
        await expect(door.locator("figcaption")).toBeVisible();
      }
      for (const id of ["gateway-hero-trust", "gateway-hero-network", "gateway-demo-section", "gateway-screens-section", "gateway-start-steps", "gateway-source-section"]) {
        const section = page.getByTestId(id);
        await section.scrollIntoViewIfNeeded();
        await expect(section).toBeVisible();
        await expect
          .poll(
            () =>
              section.evaluate((el) => {
                let o = 1;
                for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
                return o;
              }),
            { message: `${id} is drawn transparent without scripting` },
          )
          .toBe(1);
      }
    });
  });
});
