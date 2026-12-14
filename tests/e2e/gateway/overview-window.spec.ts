import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The Overview's first screen is the headline and the download over one real window of the app
 * (docs/specs/2026-12-14-overview-window-hero.md, criteria 2, 3, 7 and 8, as revised).
 */

/** The hero window's capture in CSS pixels (`HERO_PICTURES.window`); it draws at no less than 0.8 of it. */
const WINDOW = { width: 1240, height: 720 };
/** The phone's cut, drawn at 1:1 (`HERO_PICTURES.narrow`). */
const NARROW = { width: 342, height: 400 };
const LEGIBLE_SHARE = 0.8;
/** The share of the capture's height a short first view may keep, cropping its empty margins (`--overview-hero-crop`). */
const CROP_FLOOR = 0.92;
const PAGE_HEIGHT_MAX = 3500;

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
    test(`1440×900 ${locale}: a two-line headline, its lead and the download in view, the window at 0.8 of its capture or more`, async ({ page }) => {
      await open(page, `/${locale}/overview/`, { width: 1440, height: 900 });
      // Each of the headline's two sentences is a block; a line is its height over the line height.
      const lines = await page
        .locator("h1 > span")
        .evaluateAll((spans) => spans.reduce((sum, span) => sum + Math.round(span.getBoundingClientRect().height / parseFloat(getComputedStyle(span).lineHeight)), 0));
      expect(lines, "headline lines").toBeLessThanOrEqual(2);
      await expect(page.getByTestId("gateway-hero-lead")).toBeVisible();
      // The picture covers its frame, so its scale is the frame's width over the capture's; a short view crops its height.
      const picture = (await page.getByTestId("gateway-hero-picture-window").boundingBox())!;
      expect(picture.width).toBeGreaterThanOrEqual(WINDOW.width * LEGIBLE_SHARE);
      expect(picture.height).toBeGreaterThanOrEqual((picture.width * WINDOW.height * CROP_FLOOR) / WINDOW.width - 1);
      const bar = (await page.getByTestId("gateway-hero-bar").boundingBox())!;
      expect(bar.y + bar.height, "the download and its trust line end inside the first view").toBeLessThanOrEqual(900);
      expect(picture.y, "the window starts inside the first view").toBeLessThan(900 / 2);
    });
  }

  test("1440×900 en: the page is at most 3,500px tall, its headings and the organization panel on one left edge, its pictures on the window's right edge", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    expect(await pageHeight(page)).toBeLessThanOrEqual(PAGE_HEIGHT_MAX);
    const box = async (locator: Locator) => (await locator.boundingBox())!;
    const left = (await box(page.locator("h1"))).x;
    // The organization row's heading sits inside its panel; the panel holds the edge.
    for (const heading of await page.locator("main h2:not(#gateway-organization-title)").all()) expect(Math.abs((await box(heading)).x - left)).toBeLessThanOrEqual(1);
    expect(Math.abs((await box(page.getByTestId("gateway-organization").locator(":scope > div"))).x - left)).toBeLessThanOrEqual(1);
    const window = await box(page.getByTestId("gateway-hero-window"));
    const right = window.x + window.width;
    for (const testId of ["gateway-loop-stage", "gateway-organization-figure", "gateway-leaves-table"]) {
      const part = await box(page.getByTestId(testId));
      expect(Math.abs(part.x + part.width - right), testId).toBeLessThanOrEqual(1);
    }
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

    // With no capture beside them, the loop's rows are a plain list: nothing to choose.
    await expect(page.getByTestId("gateway-loop-rows").getByRole("listitem")).toHaveCount(4);
    await expect(page.getByTestId("gateway-loop").getByRole("radio")).toHaveCount(0);

    await expect(page.getByTestId("gateway-hero-cta")).toHaveText(/See a sample map/);
    const sample = (await page.getByTestId("gateway-hero-cta").boundingBox())!;
    expect(sample.y + sample.height).toBeLessThanOrEqual(844);
    await context.close();
  });

  test("a hero picture that fails keeps its frame, shows its alt, and leaves the bar working", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const before = (await page.getByTestId("gateway-hero-picture").boundingBox())!;

    await page.route("**/gateway/hero-window.en.webp", (route) => route.fulfill({ status: 404, body: "" }));
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const picture = page.getByTestId("gateway-hero-picture-window");
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 0)).toBe(true);
    const after = (await page.getByTestId("gateway-hero-picture").boundingBox())!;
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
    await expect(picture).toHaveAccessibleName(/The Atlas map of this repository/);
    await page.getByTestId("gateway-hero-all-files").click();
    await expect(page).toHaveURL(/\/en\/download\/$/);
  });

  test("a loop row swaps the capture in place, by press and by arrow key", async ({ page }) => {
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const row = (id: string) => page.getByTestId(`gateway-loop-row-${id}`);
    const capture = (id: string) => page.getByTestId(`gateway-loop-capture-${id}`);
    await expect(capture("commit")).toHaveAttribute("data-state", "active");
    await row("file").click();
    await expect(row("file")).toHaveAttribute("aria-checked", "true");
    await expect(capture("file")).toHaveAttribute("data-state", "active");
    await expect(capture("file").locator("img")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(row("write")).toHaveAttribute("aria-checked", "true");
    await expect(capture("write")).toHaveAttribute("data-state", "active");
  });

  test("under reduced motion a loop row's capture still crossfades, opacity only, over --motion-settle", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    await page.getByTestId("gateway-loop-row-marks").click();
    const timing = await page.getByTestId("gateway-loop-capture-marks").evaluate((figure) => {
      const style = getComputedStyle(figure);
      const settle = getComputedStyle(document.documentElement).getPropertyValue("--motion-settle").trim();
      return { name: style.animationName, duration: style.animationDuration, settle };
    });
    expect(timing.name).toBe("panelCrossfadeIn");
    expect(parseFloat(timing.duration) * (timing.duration.endsWith("ms") ? 1 : 1000)).toBe(
      parseFloat(timing.settle) * (timing.settle.endsWith("ms") ? 1 : 1000),
    );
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
