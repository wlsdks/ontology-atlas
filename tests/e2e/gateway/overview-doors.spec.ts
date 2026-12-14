import { expect, test, type Page } from "@playwright/test";

import { expectSmoothMotion, startSmoothness, stopSmoothness } from "../motion-sampler";

/** A door picture's crop in CSS pixels (`DOOR_CROP` in `capture-gateway-screens.mjs`). */
const CROP_WIDTH = 630;
/** Each picture draws at no less than this share of its crop's width, or the app's words stop reading. */
const LEGIBLE_SHARE = 0.8;
/** How much of the Codebase picture the 1440×900 first view must show. */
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
        titleTop: title.top,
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

test.describe("overview — Codebase, then the organization folder", () => {
  for (const width of [1024, 1440, 1920]) {
    test(`${width} wide: each picture draws legibly, and the organization folder starts below the Codebase picture`, async ({ page }) => {
      await openOverview(page, width);
      const [code, fde] = await doorBoxes(page);
      for (const door of [code!, fde!]) expect(door.picture.width).toBeGreaterThanOrEqual(CROP_WIDTH * LEGIBLE_SHARE);
      expect(fde!.titleTop).toBeGreaterThan(code!.picture.top + code!.picture.height);
    });
  }

  for (const locale of ["en", "ko", "ja", "zh"]) {
    test(`1440×900 ${locale}: the headline and the top of the Codebase picture are in the first view`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${locale}/overview/`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const h1 = (await page.locator("h1").boundingBox())!;
      expect(h1.y + h1.height).toBeLessThanOrEqual(900);
      if (locale === "en" || locale === "ko") {
        // The headline holds two lines where its words run in spaces (docs/specs/2026-12-14-usability-round.md).
        const lineHeight = await page.locator("h1").evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
        expect(Math.round(h1.height / lineHeight)).toBeLessThanOrEqual(2);
      }
      const [code] = await doorBoxes(page);
      expect(code!.titleBottom).toBeLessThanOrEqual(900);
      expect(code!.picture.top + PICTURE_TOP_PX).toBeLessThanOrEqual(900);
    });
  }

  test("the organization folder's title sits above the demo", async ({ page }) => {
    await openOverview(page, 1440);
    const fdeTitle = page.getByTestId("gateway-door-fde").getByRole("heading", { level: 2 });
    const demo = page.locator("#demo");
    expect(await fdeTitle.evaluate((title, demoElement) => Boolean(title.compareDocumentPosition(demoElement!) & Node.DOCUMENT_POSITION_FOLLOWING), await demo.elementHandle())).toBe(true);
  });

  for (const locale of ["en", "ko", "ja", "zh"]) {
    test(`390×844 ${locale}: the headline and the first action are on the first screen, Codebase first`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/${locale}/overview/`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const h1 = (await page.locator("h1").boundingBox())!;
      const cta = (await page.getByTestId("gateway-hero-cta").boundingBox())!;
      expect(h1.y + h1.height).toBeLessThanOrEqual(844);
      expect(cta.y + cta.height).toBeLessThanOrEqual(844);
      const [code, fde] = await doorBoxes(page);
      expect(fde!.titleTop).toBeGreaterThan(code!.picture.top + code!.picture.height);
      // A stacked picture takes the column, the most a phone can give it.
      expect(code!.picture.width).toBeGreaterThan(330);
    });
  }

  test("a picture that fails to load keeps its section's height and still says what it shows", async ({ page }) => {
    await openOverview(page, 1440);
    const [codeBefore, fdeBefore] = await doorBoxes(page);
    await page.route("**/gateway/organization-map.*.webp", (route) => route.fulfill({ status: 404, body: "" }));
    await page.reload({ waitUntil: "load" });
    await expect(page.getByTestId("gateway-doors")).toBeVisible();
    const fde = page.getByTestId("gateway-door-fde");
    await expect.poll(() => fde.locator(".gateway-door-picture > img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth === 0)).toBe(true);

    const [codeAfter, fdeAfter] = await doorBoxes(page);
    expect(Math.abs(fdeAfter!.height - fdeBefore!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(fdeAfter!.picture.height - fdeBefore!.picture.height)).toBeLessThanOrEqual(1);
    expect(codeAfter).toEqual(codeBefore);
    await expect(fde.getByRole("img")).toHaveAccessibleName(/Refund threshold/);
    await expect(fde.locator("figcaption")).toBeVisible();
    await expect(fde.getByRole("heading", { level: 2 })).toBeVisible();
    await expect(fde.locator(".gateway-door-body")).toBeVisible();
  });
});

const figure = (page: Page, door: "code" | "fde") => page.getByTestId(`gateway-door-${door}-figure`);
const phaseOf = (page: Page, door: "code" | "fde") => figure(page, door).getAttribute("data-door-motion");
/** The door animations still running or waiting, counted in the page. */
const doorAnimations = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("[data-door-motion]")].flatMap((element) => element.getAnimations({ subtree: true })).length);

/**
 * Pauses every door animation as soon as it exists, seeks it to its end, and returns how far each
 * piece stands from where its plan puts it in the after picture, in CSS pixels.
 */
async function piecesOffTheirPlace(page: Page, door: "code" | "fde") {
  await page.waitForFunction((d) => {
    const animations = document.querySelector(`[data-testid="gateway-door-${d}-figure"]`)!.getAnimations({ subtree: true });
    for (const animation of animations) animation.pause();
    return animations.length > 0;
  }, door, { polling: "raf" });
  return page.evaluate((d) => {
    const root = document.querySelector(`[data-testid="gateway-door-${d}-figure"]`)!;
    for (const animation of root.getAnimations({ subtree: true })) {
      const timing = animation.effect!.getComputedTiming();
      animation.currentTime = Number(timing.endTime);
    }
    const picture = root.querySelector(".gateway-door-picture > img")!.getBoundingClientRect();
    return [...root.querySelectorAll<HTMLElement>("[data-door-piece]")].map((piece) => {
      const box = piece.getBoundingClientRect();
      const expected = { left: picture.left + (Number.parseFloat(piece.style.left) / 100) * picture.width, top: picture.top + (Number.parseFloat(piece.style.top) / 100) * picture.height };
      return Math.max(Math.abs(box.left - expected.left), Math.abs(box.top - expected.top));
    });
  }, door);
}

test.describe("overview — the doors play their change once", () => {
  test("1440: each picture plays when it comes into view, Codebase first, then offers Replay", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en/overview/", { waitUntil: "load" });
    await expect.poll(() => phaseOf(page, "code")).toBe("playing");
    await startSmoothness(page);
    await expect.poll(() => phaseOf(page, "code")).toBe("done");
    expect(await phaseOf(page, "fde"), "the organization folder waits below the first view").toBe("rest");
    await figure(page, "fde").scrollIntoViewIfNeeded();
    await expect.poll(() => phaseOf(page, "fde")).toBe("playing");
    await expect.poll(() => phaseOf(page, "fde")).toBe("done");
    expectSmoothMotion(await stopSmoothness(page, '[data-testid="gateway-doors"]'));
    expect(await doorAnimations(page)).toBe(0);
    await expect(page.getByTestId("gateway-door-code-replay")).toBeVisible();
    await expect(page.getByTestId("gateway-door-fde-replay")).toBeVisible();

    await page.getByTestId("gateway-door-fde-replay").click();
    expect(await phaseOf(page, "fde")).toBe("playing");
    await expect(figure(page, "fde").locator("[data-door-layer=before]")).toBeVisible();
    await expect.poll(() => phaseOf(page, "fde")).toBe("done");
    expect(await phaseOf(page, "code"), "a replay plays its own door").toBe("done");
  });

  for (const width of [1440, 390]) {
    test(`${width}: every piece ends within a pixel of its place in the after picture`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/en/overview/", { waitUntil: "load" });
      for (const door of ["code", "fde"] as const) {
        await figure(page, door).scrollIntoViewIfNeeded();
        const off = await piecesOffTheirPlace(page, door);
        expect(off.length, `${door} has pieces`).toBeGreaterThan(3);
        expect(Math.max(...off), `${door}: a piece ends off its place, so the end shows a seam`).toBeLessThanOrEqual(1);
      }
    });
  }

  test("reduced motion shows the end state at once, with no door animation and no Replay", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en/overview/", { waitUntil: "load" });
    await expect.poll(() => phaseOf(page, "fde")).toBe("done");
    expect(await doorAnimations(page)).toBe(0);
    await expect(figure(page, "code").locator(".door-motion-layers")).toBeHidden();
    await expect(figure(page, "code").locator(".door-cue")).toHaveCSS("opacity", "1");
    await expect(page.getByTestId("gateway-door-code-replay")).toHaveCount(0);
  });
});

test.describe("overview — the doors without a script", () => {
  test.use({ javaScriptEnabled: false });

  test("shows each door's after picture and cue, and no before layer", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en/overview/", { waitUntil: "load" });
    for (const door of ["code", "fde"] as const) {
      const base = figure(page, door).locator(".gateway-door-picture > img");
      await expect(base).toBeVisible();
      await expect(base).toHaveAttribute("src", door === "code" ? "/gateway/map.en.webp" : "/gateway/organization-map.en.webp");
      await expect(figure(page, door).locator(".door-motion-layers")).toBeHidden();
      await expect(figure(page, door).locator(".door-cue")).toBeVisible();
    }
  });
});

