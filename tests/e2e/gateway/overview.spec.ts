import { expect, test, type Page } from "@playwright/test";
import { PLACE_IDS } from "../../../src/views/download/ui/overview/places";

/** The Overview shows every place of the app, in the order of the app's own rail, in pictures of the app. */

const LAPTOP = { width: 1440, height: 900 };

async function open(page: Page, path: string, viewport: { width: number; height: number } = LAPTOP) {
  await page.setViewportSize(viewport);
  await page.goto(path, { waitUntil: "load" });
  await expect(page.getByTestId("overview-start").locator("h1")).toBeVisible();
}

const placesOf = (page: Page) => page.getByTestId("overview-place");
const lit = (page: Page) => page.getByTestId("overview-rail").locator("a[aria-current]");

for (const locale of ["ko", "en"]) {
  test(`${locale}: all twelve places stand in the app's order, each with a picture that loads`, async ({ page }) => {
    await open(page, `/${locale}/overview/`);
    expect(PLACE_IDS.length).toBe(12);
    expect(await placesOf(page).evaluateAll((places) => places.map(({ id }) => id))).toEqual(PLACE_IDS);
    expect(await page.getByTestId("overview-rail").locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(PLACE_IDS.map((id) => `#${id}`));
    for (const id of PLACE_IDS) {
      const picture = page.locator(`#${id} img`).first();
      await picture.scrollIntoViewIfNeeded();
      await expect(picture).toHaveAttribute("alt", /\S/);
      await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth), { message: `${locale}: the picture of ${id}` }).toBeGreaterThan(0);
      expect(await picture.evaluate((image: HTMLImageElement) => image.currentSrc)).toContain(`.${locale}.webp`);
    }
  });
}

test("the rail lights the place in view, and a key on it goes there", async ({ page }) => {
  await open(page, "/en/overview/");
  await page.locator("#git").evaluate((place) => place.scrollIntoView({ block: "start" }));
  await expect(lit(page)).toHaveText("Git");
  const rail = page.getByTestId("overview-rail");
  await rail.getByRole("link", { name: "Review", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(rail.getByRole("link", { name: "Git", exact: true })).toBeFocused();
  // Map and Harness share a row, so a press must light the one it named.
  for (const name of ["Map", "Harness", "Tickets"]) {
    await rail.getByRole("link", { name, exact: true }).press("Enter");
    await expect(lit(page)).toHaveText(name);
    await expect(placesOf(page).filter({ has: page.getByRole("heading", { name: new RegExp(`^${name}`) }) })).toBeInViewport();
  }
});

test.describe("with scripting off", () => {
  test.use({ javaScriptEnabled: false });

  test("every place is there, a link of the rail goes to it, and the finished task shows", async ({ page }) => {
    await open(page, "/en/overview/");
    await expect(placesOf(page)).toHaveCount(12);
    for (const place of await placesOf(page).all()) await expect(place).toBeVisible();
    await expect(page.getByTestId("overview-window").locator('img[alt=""]')).toBeHidden();
    await page.getByTestId("overview-rail").getByRole("link", { name: "This computer" }).click();
    await expect(page.locator("#thisComputer")).toBeInViewport();
  });
});

test("an old link lands on what holds it now", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  for (const [from, to, holds] of [
    ["/en/download/#faq", /\/en\/overview\/#leaves$/, "#leaves"],
    ["/en/overview/#git", /\/en\/overview\/#git$/, "#git"],
    ["/en/overview/#map", /\/en\/overview\/#map$/, "#map"],
    ["/en/overview/#review", /\/en\/overview\/#changes$/, "#changes"],
    ["/en/overview/#wait", /\/en\/overview\/#forYou$/, "#forYou"],
    ["/en/overview/#again", /\/en\/overview\/#workStatus$/, "#workStatus"],
    ["/en/overview/#overlap", /\/en\/overview\/#same-part$/, "#same-part"],
    ["/en/overview/#tiles", /\/en\/overview\/#places$/, "#places"],
    ["/en/overview/#teach", /\/en\/guide\/organization-folder\/$/, "h1"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(from);
    await expect(page).toHaveURL(to);
    await expect(page.locator(holds).first()).toBeInViewport();
  }
});

for (const locale of ["en", "ko", "ja", "zh"]) {
  test(`${locale}: the claim, the file and most of the first window stand in a 1440x900 window`, async ({ page }) => {
    await open(page, `/${locale}/overview/`);
    await expect(page.locator("h1")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("overview-hero-others")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("overview-window")).toBeInViewport({ ratio: 0.6 });
  });

  test(`${locale}: a phone scrolls down only`, async ({ page }) => {
    await open(page, `/${locale}/overview/`, { width: 390, height: 844 });
    const beside = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main *")].filter((part) => part.getClientRects().length > 0 && part.getBoundingClientRect().right > innerWidth + 1).map((part) => part.outerHTML.slice(0, 120)),
    );
    expect(beside).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}

test("shows no Windows visitor the Mac's file before the page's code comes", async ({ browser }) => {
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36" });
  const page = await context.newPage();
  let letCodeCome = () => {};
  const held = new Promise<void>((resolve) => { letCodeCome = resolve; });
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/overview/", { waitUntil: "commit" });
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByTestId("overview-hero-file")).toBeHidden();
  await expect(page.getByTestId("overview-closing-file")).toBeHidden();
  letCodeCome();
  await expect(page.getByTestId("overview-hero-file")).toContainText("Windows");
  await context.close();
});
