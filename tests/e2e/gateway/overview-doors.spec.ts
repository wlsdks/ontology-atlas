import { expect, test, type Page } from "@playwright/test";

/** A door picture's crop in CSS pixels (`DOOR_CROP` in `capture-gateway-screens.mjs`). */
const CROP_WIDTH = 630;
/** Each picture draws at no less than this share of its crop's width, or the app's words stop reading. */
const LEGIBLE_SHARE = 0.8;
/** How much of both pictures the 1440×900 first view must show. */
const PICTURE_TOP_PX = 200;

const doorBoxes = (page: Page) =>
  page.evaluate(() =>
    ["code", "fde"].map((door) => {
      const item = document.querySelector(`[data-testid="gateway-door-${door}"]`)!;
      const box = item.getBoundingClientRect();
      const picture = item.querySelector(".gateway-door-picture")!.getBoundingClientRect();
      const title = item.querySelector("h2")!.getBoundingClientRect();
      return {
        height: box.height,
        titleBottom: title.bottom,
        picture: { top: picture.top, width: picture.width, height: picture.height },
      };
    }),
  );

async function openOverview(page: Page, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto("/en/overview/", { waitUntil: "load" });
  await expect(page.getByTestId("gateway-doors")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test.describe("overview — two doors", () => {
  for (const width of [1024, 1440, 1920]) {
    test(`${width} wide: both doors and both pictures are one height`, async ({ page }) => {
      await openOverview(page, width);
      const [code, fde] = await doorBoxes(page);
      expect(Math.abs(code!.height - fde!.height), "the doors differ in height").toBeLessThanOrEqual(1);
      expect(Math.abs(code!.picture.height - fde!.picture.height), "the pictures differ in height").toBeLessThanOrEqual(1);
      expect(Math.abs(code!.picture.top - fde!.picture.top), "the pictures start on different rows").toBeLessThanOrEqual(1);
    });
  }

  test("1440×900: both titles and the top of both pictures are in the first view, each picture legible", async ({ page }) => {
    await openOverview(page, 1440, 900);
    for (const door of await doorBoxes(page)) {
      expect(door.titleBottom).toBeLessThanOrEqual(900);
      expect(door.picture.top + PICTURE_TOP_PX).toBeLessThanOrEqual(900);
      expect(door.picture.width).toBeGreaterThanOrEqual(CROP_WIDTH * LEGIBLE_SHARE);
    }
  });

  test("390×844: the headline and the first action are on the first screen, the doors stacked Codebase first", async ({ page }) => {
    await openOverview(page, 390, 844);
    const h1 = (await page.locator("h1").boundingBox())!;
    const cta = (await page.getByTestId("gateway-hero-cta").boundingBox())!;
    expect(h1.y + h1.height).toBeLessThanOrEqual(844);
    expect(cta.y + cta.height).toBeLessThanOrEqual(844);
    const [code, fde] = await doorBoxes(page);
    expect(code!.picture.top).toBeLessThan(fde!.picture.top);
    // A stacked picture takes the column, the most a phone can give it.
    expect(code!.picture.width).toBeGreaterThan(330);
  });

  test("a picture that fails to load keeps its door's height and still says what it shows", async ({ page }) => {
    await openOverview(page, 1440);
    const [codeBefore, fdeBefore] = await doorBoxes(page);
    await page.route("**/gateway/organization-map.*.webp", (route) => route.fulfill({ status: 404, body: "" }));
    await page.reload({ waitUntil: "load" });
    await expect(page.getByTestId("gateway-doors")).toBeVisible();
    const fde = page.getByTestId("gateway-door-fde");
    await expect.poll(() => fde.locator("img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth === 0)).toBe(true);

    const [codeAfter, fdeAfter] = await doorBoxes(page);
    expect(Math.abs(fdeAfter!.height - fdeBefore!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(fdeAfter!.picture.height - fdeBefore!.picture.height)).toBeLessThanOrEqual(1);
    expect(codeAfter).toEqual(codeBefore);
    await expect(fde.getByRole("img")).toHaveAccessibleName(/Refund threshold/);
    await expect(fde.locator("figcaption")).toBeVisible();
    await expect(fde.getByRole("heading", { level: 2 })).toBeVisible();
    await expect(fde.locator("li")).toHaveCount(3);
  });
});
