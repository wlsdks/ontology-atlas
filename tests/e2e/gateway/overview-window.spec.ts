import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The Overview's first screen is the claim and the download over one real window of the app, which
 * plays what happens after a commit once (docs/specs/2026-12-14-overview-window-hero.md, criteria 2,
 * 3, 7 and 8, as revised).
 */

/** The hero window's capture in CSS pixels (`HERO_PICTURES.window`); it draws at no less than 0.8 of it. */
const WINDOW = { width: 1240, height: 664 };
/** The phone's cut, drawn at 1:1 (`HERO_PICTURES.narrow`). */
const NARROW = { width: 342, height: 400 };
const LEGIBLE_SHARE = 0.8;
/** The Overview's column cap (`--overview-column-max`), the capture's own width. */
const COLUMN_MAX = 1240;
const PAGE_HEIGHT_MAX = 3500;
/** Japanese states the claim in longer lines; its first takes two rows (`gateway.css`). */
const HEADLINE_LINES: Record<string, number> = { en: 2, ko: 2, ja: 3, zh: 2 };

async function open(page: Page, path: string, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.goto(path, { waitUntil: "load" });
  await expect(page.getByTestId("gateway-hero-window")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** The element that scrolls the page: the site layout scrolls one box, not the document. */
const pageHeight = (page: Page) =>
  page.evaluate(() => {
    const host = [...document.querySelectorAll("*")].find(
      (element) => element.scrollHeight - element.clientHeight > 2 && ["auto", "scroll"].includes(getComputedStyle(element).overflowY),
    );
    return host ? host.scrollHeight : document.documentElement.scrollHeight;
  });

test.describe("overview — the window is the hero", () => {
  for (const locale of ["en", "ko", "ja", "zh"]) {
    test(`1440×900 ${locale}: a short headline, its lead and the download in view, the whole window at 0.8 of its capture or more`, async ({ page }) => {
      await open(page, `/${locale}/overview/`, { width: 1440, height: 900 });
      // Each of the headline's two sentences is a block; a line is its height over the line height.
      const lines = await page
        .locator("h1 > span")
        .evaluateAll((spans) => spans.reduce((sum, span) => sum + Math.round(span.getBoundingClientRect().height / parseFloat(getComputedStyle(span).lineHeight)), 0));
      expect(lines, "headline lines").toBeLessThanOrEqual(HEADLINE_LINES[locale]!);
      await expect(page.getByTestId("gateway-hero-lead")).toBeVisible();
      // The picture fills its frame at the capture's own ratio, uncropped, and ends inside the first view.
      const picture = (await page.getByTestId("gateway-hero-picture-window").boundingBox())!;
      expect(picture.width).toBeGreaterThanOrEqual(WINDOW.width * LEGIBLE_SHARE);
      expect(Math.abs(picture.height - (picture.width * WINDOW.height) / WINDOW.width)).toBeLessThanOrEqual(1);
      expect(picture.y + picture.height, "the whole window is in the first view").toBeLessThanOrEqual(900);
      const bar = (await page.getByTestId("gateway-hero-bar").boundingBox())!;
      expect(bar.y + bar.height, "the download and its trust line end inside the first view").toBeLessThanOrEqual(900);
      expect(picture.y, "the window starts inside the first view").toBeLessThan(900 / 2);
    });
  }

  test("1440×900 en: the page is at most 3,500px tall, its headings on one left edge, its pictures on the window's right edge", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    expect(await pageHeight(page)).toBeLessThanOrEqual(PAGE_HEIGHT_MAX);
    const box = async (locator: Locator) => (await locator.boundingBox())!;
    const left = (await box(page.locator("h1"))).x;
    for (const heading of await page.locator("main h2").all()) expect(Math.abs((await box(heading)).x - left)).toBeLessThanOrEqual(1);
    const window = await box(page.getByTestId("gateway-hero-window"));
    const right = window.x + window.width;
    for (const testId of ["gateway-loop-rows", "gateway-organization-figure", "gateway-leaves-table"]) {
      const part = await box(page.getByTestId(testId));
      expect(Math.abs(part.x + part.width - right), testId).toBeLessThanOrEqual(1);
    }
  });

  test("1920×1080 en: the column stops at the capture's width, centred, the nav on its left edge", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1920, height: 1080 });
    const box = async (testId: string) => (await page.getByTestId(testId).boundingBox())!;
    const window = await box("gateway-hero-window");
    expect(window.width).toBeLessThanOrEqual(COLUMN_MAX);
    expect(Math.abs(window.x - (1920 - window.width) / 2)).toBeLessThanOrEqual(1);
    const left = (await page.locator("h1").boundingBox())!.x;
    expect(Math.abs(left - window.x)).toBeLessThanOrEqual(1);
    const brand = (await page.getByTestId("download-gnb").getByRole("link").first().boundingBox())!;
    expect(Math.abs(brand.x - window.x), "the nav's brand").toBeLessThanOrEqual(1);
  });

  test("390×844: the panel's cut at 1:1, no picture drawn smaller than 0.8 of itself, the sample map on the first screen", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    });
    const page = await context.newPage();
    await page.goto("/en/overview/", { waitUntil: "load" });
    const narrow = page.getByTestId("gateway-hero-picture-narrow");
    await expect(narrow).toBeVisible();
    await expect.poll(() => narrow.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(NARROW.width * 2);
    const box = (await narrow.boundingBox())!;
    expect(box.width).toBe(NARROW.width);
    expect(box.height).toBe(NARROW.height);
    await expect(page.getByTestId("gateway-hero-picture-window")).toBeHidden();

    // Every other picture a phone draws keeps 0.8 of its capture's CSS size; the loop and organization rows draw none.
    const small = await page.locator("main img").evaluateAll((images) =>
      (images as HTMLImageElement[])
        .filter((image) => image.getClientRects().length > 0 && image.getAttribute("data-testid") !== "gateway-hero-picture-narrow")
        .filter((image) => image.getBoundingClientRect().width < Number(image.getAttribute("width")) * 0.8)
        .map((image) => image.getAttribute("src")),
    );
    expect(small).toEqual([]);

    // The loop's steps are a plain list: nothing to choose.
    await expect(page.getByTestId("gateway-loop-rows").getByRole("listitem")).toHaveCount(4);
    await expect(page.getByTestId("gateway-loop").getByRole("radio")).toHaveCount(0);

    await expect(page.getByTestId("gateway-hero-cta")).toHaveText(/See a sample map/);
    const sample = (await page.getByTestId("gateway-hero-cta").boundingBox())!;
    expect(sample.y + sample.height).toBeLessThanOrEqual(844);
    await context.close();
  });

  test("a hero picture that fails keeps its frame, shows its alt, and leaves the bar working", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const before = (await page.getByTestId("gateway-hero-motion").boundingBox())!;

    await page.route("**/gateway/hero-window.en.webp", (route) => route.fulfill({ status: 404, body: "" }));
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const picture = page.getByTestId("gateway-hero-picture-window");
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 0)).toBe(true);
    const after = (await page.getByTestId("gateway-hero-motion").boundingBox())!;
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
    await expect(picture).toHaveAccessibleName(/The Atlas map of this repository/);
    await page.getByTestId("gateway-hero-all-files").click();
    await expect(page).toHaveURL(/\/en\/download\/$/);
  });

  test("the window plays once when first seen and holds the open map; the button then replays it", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const stage = page.getByTestId("gateway-hero-motion");
    await expect(stage).toHaveAttribute("data-hero-motion", "running");
    // A condition wait on the play's own end: it runs about 6.5 s.
    await expect(stage).toHaveAttribute("data-hero-motion", "done", { timeout: 20_000 });
    await expect.poll(() => page.getByTestId("gateway-hero-picture-window").evaluate((img) => getComputedStyle(img).opacity)).toBe("1");
    const toggle = page.getByTestId("gateway-hero-motion-toggle");
    await expect(toggle).toHaveAccessibleName(/Replay/);
    await toggle.click();
    await expect(stage).toHaveAttribute("data-hero-motion", "running");
  });

  test("the pause button holds every layer still, and a step plays from its own beat", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const stage = page.getByTestId("gateway-hero-motion");
    await expect(stage).toHaveAttribute("data-hero-motion", "running");
    const toggle = page.getByTestId("gateway-hero-motion-toggle");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    // The play's own animations, not a control's colour transition.
    const play = () =>
      page.getByTestId("gateway-hero-window").evaluate((figure) =>
        figure
          .getAnimations({ subtree: true })
          .filter((animation) => ((animation.effect as KeyframeEffect | null)?.target as Element | null)?.hasAttribute("data-hero-layer"))
          .map((animation) => ({ state: animation.playState, time: Number(animation.currentTime) })),
      );
    const states = async () => [...new Set((await play()).map((animation) => animation.state))];
    await expect.poll(states).toEqual(["paused"]);

    await page.getByTestId("gateway-hero-step-open").click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect.poll(states).toEqual(["running"]);
    // The open step starts as the veil has lifted (`HERO_MOTION_STEPS`).
    expect(Math.min(...(await play()).map((animation) => animation.time))).toBeGreaterThanOrEqual(3500);
  });

  test("under reduced motion the window is the open map, still, with no control", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const stage = page.getByTestId("gateway-hero-motion");
    await expect(stage).toHaveAttribute("data-hero-motion", "still");
    await expect(page.getByTestId("gateway-hero-motion-toggle")).toHaveCount(0);
    expect(await page.getByTestId("gateway-hero-window").evaluate((figure) => figure.getAnimations({ subtree: true }).length)).toBe(0);
    expect(await page.getByTestId("gateway-hero-picture-window").evaluate((img) => getComputedStyle(img).opacity)).toBe("1");
  });

  test("an old link to a removed section lands on the section that holds it now", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en/download/#faq");
    await expect(page).toHaveURL(/\/en\/overview\/#leaves$/);
    await expect(page.getByTestId("gateway-leaves")).toBeInViewport();
    await page.goto("about:blank");
    await page.goto("/en/overview/#faq");
    await expect(page).toHaveURL(/\/en\/overview\/#leaves$/);
    await expect(page.getByTestId("gateway-leaves")).toBeInViewport();
    await page.goto("about:blank");
    await page.goto("/en/overview/#screens");
    await expect(page).toHaveURL(/\/en\/overview\/#loop$/);
    await expect(page.getByTestId("gateway-loop")).toBeInViewport();
  });
});
