import { expect, test, type Page } from "@playwright/test";

import { FIT_LOCALES } from "../locales";
import { clippedText, isOverflowing, measureOverflow, mediaBandFloors, outsideWindow } from "../page-fit";
import { CUT_TEXT, ZOOMED_ROOT_PX } from "../settings/text-zoom-probes";
import { waitForPageSettled } from "../settle";
import { waitForDocumentPaint } from "../visual-ready";

/**
 * The website's own pages, in every language, at the narrowest width of every band their stylesheets
 * declare from a tablet up. They are measured here and not in the app's sweeps, because the app folder answers both
 * addresses with its not-found screen. One load per page is resized through the widths.
 */
test.use({ contextOptions: { reducedMotion: "reduce" } });

/**
 * Each page and an element only it holds: without the proof, a not-found screen would be measured and
 * pass. The addresses are written out so the app-route runtime check reads them as public pages.
 */
const websitePages = (locale: string) => [
  { name: "overview", url: `/${locale}/overview/`, proof: "overview-closing" },
  { name: "download", url: `/${locale}/download/`, proof: "download-check-record" },
];

/** A tablet held upright, the narrowest window the website is checked in; phones get their own work later. */
const TABLET = 768;

async function settledAt(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await waitForDocumentPaint(page);
}

for (const locale of FIT_LOCALES) {
  test(`the website's pages fit in ${locale} at every width band`, async ({ page }) => {
    for (const { name, url, proof } of websitePages(locale)) {
      await page.setViewportSize({ width: TABLET, height: 900 });
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId(proof).first(), `${url} did not open`).toBeAttached();
      await waitForPageSettled(page);
      const widths = await mediaBandFloors(page, TABLET);
      expect(widths.length, "the stylesheets declare width bands; none read means the reader broke").toBeGreaterThan(3);
      for (const width of widths) {
        await test.step(`${name} ${width} wide`, async () => {
          await settledAt(page, width);
          expect.soft(await clippedText(page), `${name} at ${width} clips no text`).toEqual([]);
          expect.soft(await outsideWindow(page), `${name} at ${width} keeps every control in the window`).toEqual([]);
          const overflow = await measureOverflow(page);
          expect.soft(isOverflowing(overflow), `${name} at ${width} scrolls sideways: ${JSON.stringify(overflow)}`).toBe(false);
        });
      }
    }
  });
}

test("the website's pages keep their text reachable at a browser text size of 200%", async ({ playwright, baseURL }) => {
  const browser = await playwright.chromium.launch({ args: ["--blink-settings=defaultFontSize=32,defaultFixedFontSize=26"] });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 1040, height: 720 }, reducedMotion: "reduce" });
    for (const { name, url, proof } of websitePages("ko")) {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId(proof).first()).toBeAttached();
      await waitForPageSettled(page);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${ZOOMED_ROOT_PX}px`);
      expect.soft((await page.evaluate(eval(CUT_TEXT))) as string[], `${name}: text cut off with no way to see the rest`).toEqual([]);
      if (url.includes("/overview/")) {
        const claim = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
        const tabs = (await page.getByRole("navigation").first().boundingBox())!;
        expect.soft(claim.y, `${name}: the claim stands below the site's tabs`).toBeGreaterThanOrEqual(tabs.y + tabs.height);
      }
    }
  } finally {
    await browser.close();
  }
});
