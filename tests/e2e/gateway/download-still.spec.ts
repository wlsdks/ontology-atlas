import { expect, test, type Page } from "@playwright/test";
import { seedFirstRunSeen } from "../first-run-seed";
import { waitFrames } from "../settle";

function scrollHostTo(page: Page, top: number | "bottom"): Promise<void> {
  return page.evaluate((target) => {
    const host =
      [...document.querySelectorAll<HTMLElement>("*")].find(
        (el) => el.scrollHeight - el.clientHeight > 2 && ["auto", "scroll"].includes(getComputedStyle(el).overflowY),
      ) ?? document.scrollingElement!;
    host.scrollTop = target === "bottom" ? host.scrollHeight : target;
  }, top);
}

/** Reduced motion is fully still; with scripting off every section's text is visible. */
test.describe("overview — still", () => {
  test("under reduced motion nothing animates and the finished task shows from the start", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seedFirstRunSeen(page);
    /* Sampling getAnimations() misses a transition that starts and ends between samples, such as a layout that changes on hydration. */
    await page.addInitScript(() => {
      const runs: string[] = [];
      (window as unknown as { __transitionRuns: string[] }).__transitionRuns = runs;
      addEventListener(
        "transitionrun",
        (event) => {
          // Words kept back until the visitor's computer is known then show at once: visibility has nothing between its ends.
          if (/color|^visibility$/i.test(event.propertyName)) return;
          const target = event.target as Element;
          runs.push(`${event.propertyName} on ${target.closest("[data-testid]")?.getAttribute("data-testid") ?? target.tagName}`);
        },
        true,
      );
    });
    await page.goto("/en/overview/?guides=off", { waitUntil: "load" });
    await expect(page.getByTestId("overview-start").locator("h1")).toBeVisible();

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
    expect([...new Set(transitionRuns)], "something moved under reduced motion").toEqual([]);

    // The running task that gives way to the finished one is not shown at all.
    await expect(page.getByTestId("overview-window").locator('img[alt=""]')).toBeHidden();
  });

  test.describe("with scripting off", () => {
    test.use({ javaScriptEnabled: false });

    test("every section's words are visible", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/en/overview/", { waitUntil: "load" });
      const headings = page.locator("main h1, main h2");
      expect(await headings.count()).toBe(5);
      for (const heading of await headings.all()) await expect(heading).toBeVisible();
      for (const id of ["overview-hero-others", "overview-hero-needs", "overview-closing-others", "overview-leaves"]) await expect(page.getByTestId(id)).toBeVisible();
    });
  });
});
