import { expect, test, type Page } from "@playwright/test";
import { seedFirstRunSeen } from "../first-run-seed";
import { waitFrames } from "../settle";

const SCENES = ["start", "wait", "again", "map", "git", "review"];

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
  test("under reduced motion nothing animates and every scene stands on its last picture", async ({ page }) => {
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

    const drawn = () => page.evaluate((names) => names.map((name) => document.querySelector(`[data-testid="overview-stage-${name}"]`)!.innerHTML), SCENES);
    await expect.poll(async () => (await drawn()).every(Boolean), { message: "a scene never came" }).toBe(true);
    const first = await drawn();
    await waitFrames(page, 20);
    expect(await drawn(), "a scene moved by itself").toEqual(first);
    // The first scene ends on the agent's report, with what it left out.
    await expect(page.getByTestId("overview-stage-start").getByText("The order history page is not fixed.")).toBeVisible();
  });

  test.describe("with scripting off", () => {
    test.use({ javaScriptEnabled: false });

    test("every section's words are visible and no empty stage keeps a place", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/en/overview/", { waitUntil: "load" });
      const headings = page.locator("main h1, main h2");
      expect(await headings.count()).toBe(SCENES.length + 2);
      for (const heading of await headings.all()) await expect(heading).toBeVisible();
      for (const id of ["overview-hero-others", "overview-leaves", "overview-closing-others", "overview-needs"]) await expect(page.getByTestId(id)).toBeVisible();
      for (const name of SCENES) await expect(page.getByTestId(`overview-stage-${name}`)).toBeHidden();
    });
  });
});
