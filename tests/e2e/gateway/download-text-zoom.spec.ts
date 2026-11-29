import { expect, test } from "@playwright/test";

/**
 * The download page at the browser's own text size of 200%, on the website that serves it; the app's
 * screens at that size are `settings/text-zoom-layout.spec.ts`. Playwright accepts `launchOptions`
 * only at the top of a file.
 */
test.use({
  launchOptions: {
    args: ["--blink-settings=defaultFontSize=32,defaultFixedFontSize=26"],
  },
});

test.describe("the download page at a 200% browser text size", () => {
  test("the gateway headline never gets smaller than its section title", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 900 });
    // A public page: the site serves it to a browser that has no app runtime, so it opens plainly.
    await page.goto("/ko/download/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 30_000 });

    // `--text-monument`'s `cqw` term cannot be reached by text zoom, so while its floor was
    // `40px` the `h1` stood at 40px (768) and 44.54px (1024) under its own 46px `h2`s — a page
    // whose headline was smaller than its sections. The floor is `2.5rem` now, the same 40px
    // at the default root.
    const sizes = await page.evaluate(() => {
      const size = (el: Element) => Number.parseFloat(getComputedStyle(el).fontSize);
      const painted = (el: Element) => el.getBoundingClientRect().width > 2;
      return {
        h1: [...document.querySelectorAll("h1")].filter(painted).map(size),
        h2: [...document.querySelectorAll("h2")].filter(painted).map(size),
      };
    });
    expect(sizes.h1.length, "there is no h1, so nothing to measure").toBeGreaterThan(0);
    expect(sizes.h2.length, "there is no h2, so nothing to compare").toBeGreaterThan(0);
    expect(Math.min(...sizes.h1)).toBeGreaterThanOrEqual(Math.max(...sizes.h2));
  });
});
