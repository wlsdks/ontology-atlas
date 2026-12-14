import { expect, test, type Page } from "@playwright/test";

/**
 * The Overview's first screen is one commit of an example store: its files, and the features the
 * app marked for it (docs/specs/2026-12-14-overview-legible.md).
 */

const COLUMN = 1040;
const PAGE_HEIGHT_MAX = 2700;
/** The pictures' CSS sizes (`STORE_PICTURES`); they are drawn at no less than this, or cut, never shrunk. */
const MAP_HEIGHT = 262;
const CONCEPT_PANEL_LEAST = 300;

async function open(page: Page, path: string, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.goto(path, { waitUntil: "load" });
  await expect(page.getByTestId("gateway-store")).toBeVisible();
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

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

test.describe("overview: one commit, its files and its features", () => {
  for (const locale of ["en", "ko", "ja", "zh"]) {
    test(`1440x900 ${locale}: a two-line claim, every file button and the whole example in the first view`, async ({ page }) => {
      await open(page, `/${locale}/overview/`, { width: 1440, height: 900 });
      const lines = await page
        .locator("h1 > span")
        .evaluateAll((spans) => spans.map((span) => Math.round(span.getBoundingClientRect().height / parseFloat(getComputedStyle(span).lineHeight))));
      expect(lines, "rows of each stored line").toEqual([1, 1]);
      const bar = await box(page, '[data-testid="gateway-hero-bar"]');
      const store = await box(page, '[data-testid="gateway-store"]');
      expect(bar.y + bar.height).toBeLessThanOrEqual(store.y);
      expect(store.y + store.height, "the example ends inside the first view").toBeLessThanOrEqual(900);
      expect(store.width).toBeLessThanOrEqual(COLUMN);
      expect((await box(page, '[data-testid="gateway-store-map"]')).height).toBeGreaterThanOrEqual(MAP_HEIGHT - 1);
      expect(await pageHeight(page)).toBeLessThanOrEqual(PAGE_HEIGHT_MAX);
      const left = (await box(page, "h1")).x;
      for (const heading of await page.locator("main h2").all()) expect(Math.abs((await heading.boundingBox())!.x - left)).toBeLessThanOrEqual(1);
    });
  }

  for (const [width, height] of [[390, 844], [320, 640]] as const) {
    test(`${width}x${height} en: both pictures keep their size, nothing runs off the side`, async ({ page }) => {
      await open(page, "/en/overview/", { width, height });
      expect((await box(page, '[data-testid="gateway-store-map"]')).height).toBeGreaterThanOrEqual(MAP_HEIGHT - 1);
      expect((await box(page, '[data-testid="gateway-open-picture"]')).height).toBeGreaterThanOrEqual(CONCEPT_PANEL_LEAST);
      const off = await page.locator("main *").evaluateAll((elements) => elements.filter((element) => element.getBoundingClientRect().right > innerWidth + 1).length);
      expect(off).toBe(0);
      const cta = await box(page, '[data-testid="gateway-hero-cta"]');
      expect(cta.y + cta.height).toBeLessThanOrEqual(height);
    });
  }

  test("the marks fade in once over the map and stay; under reduced motion they are there at once", async ({ page }) => {
    const opacity = () => page.getByTestId("gateway-store-map").evaluate((img) => getComputedStyle(img).opacity);
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    await expect.poll(opacity).toBe("1");
    expect(await page.getByTestId("gateway-store").evaluate((figure) => figure.getAnimations({ subtree: true }).filter((one) => one.playState === "running").length)).toBe(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await opacity()).toBe("1");
  });

  test("a map picture that fails leaves its frame, its alt and the named features", async ({ page }) => {
    await page.route("**/gateway/store-map*.webp", (route) => route.fulfill({ status: 404, body: "" }));
    await open(page, "/en/overview/", { width: 1440, height: 900 });
    const picture = page.getByTestId("gateway-store-map");
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 0)).toBe(true);
    await expect(picture).toHaveAccessibleName(/Refund Processing/);
    expect((await box(page, ".overview-store-map")).height).toBeGreaterThanOrEqual(MAP_HEIGHT - 1);
    await expect(page.getByTestId("gateway-store-features").getByRole("button")).toHaveCount(3);
  });

  test("an old link to a removed section lands on the section that holds it now", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [from, to, section] of [
      ["/en/download/#faq", /\/en\/overview\/#leaves$/, "gateway-leaves"],
      ["/en/overview/#screens", /\/en\/overview\/#open$/, "gateway-open"],
      ["/en/overview/#loop", /\/en\/overview\/#steps$/, "gateway-steps"],
    ] as const) {
      await page.goto("about:blank");
      await page.goto(from);
      await expect(page).toHaveURL(to);
      await expect(page.getByTestId(section)).toBeInViewport();
    }
  });
});
