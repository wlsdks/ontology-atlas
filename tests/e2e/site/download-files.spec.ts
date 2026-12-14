import { expect, test, type Page } from "@playwright/test";

import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from "../../../src/views/download/model/macos-release.generated";

/**
 * `/download` as the website serves it: the visitor's file first, then one list of every file whose
 * rows open in place. The list must not depend on the guess, and must work with scripts off.
 */

const LINUX_X64 = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WINDOWS_X64 = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ROW_ORDER = ["download-row-mac", "download-row-windows", "download-row-linux", "download-row-other"];
/** The page shows one release, so a system whose newest files are another release's has none here. */
const RELEASE_HASHES = [MACOS_RELEASE, WINDOWS_RELEASE, LINUX_RELEASE]
  .filter((release) => release.tag === MACOS_RELEASE.tag)
  .flatMap((release) => release.assets.map((asset) => asset.sha256));

/** The page scrolls inside the site frame, not the document, so its height is the scroller's. */
function pageHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const main = document.getElementById("main")!;
    const host = [...document.querySelectorAll<HTMLElement>("*")].find(
      (el) => el.contains(main) && el.scrollHeight - el.clientHeight > 2 && ["auto", "scroll"].includes(getComputedStyle(el).overflowY),
    );
    return host ? host.scrollHeight + host.getBoundingClientRect().top : document.documentElement.scrollHeight;
  });
}

const rowOrder = (page: Page) =>
  page.locator('[data-testid^="download-row-"]:not([data-testid$="-missing"])').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-testid")));

const bottom = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((elements) => Math.max(...elements.map((element) => element.getBoundingClientRect().bottom)));

test.describe("the download page", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("shows the visitor's file and every file link in the first screen, and no guess moves the list", async ({ browser }) => {
    for (const locale of ["en", "ko"]) {
      const listTops: number[] = [];
      for (const userAgent of [MAC, WINDOWS_X64, LINUX_X64]) {
        const context = await browser.newContext({ userAgent, viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await page.goto(`/${locale}/download/`, { waitUntil: "load" });
        const own = userAgent === MAC ? "download-lead-dmg" : userAgent === WINDOWS_X64 ? "download-lead-exe" : "download-lead-deb";
        await expect(page.getByTestId(own)).toBeVisible();
        expect(await rowOrder(page)).toEqual(ROW_ORDER);
        expect(await bottom(page, '[data-testid="download-lead"], a[data-testid^="download-file-"]')).toBeLessThanOrEqual(900);
        listTops.push((await page.getByTestId("download-rows").boundingBox())!.y);
        const heights = await page.locator("section:has(> details)").evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
        expect(new Set(heights).size, `${locale} closed row heights ${heights.join(", ")}`).toBe(1);
        await context.close();
      }
      expect(Math.max(...listTops) - Math.min(...listTops), `${locale} list tops ${listTops.join(", ")}`).toBeLessThanOrEqual(1);
    }
  });

  test("stays short with every row closed, and never scrolls sideways", async ({ page }) => {
    for (const [width, height, limit] of [
      [1440, 900, 1500],
      [800, 900, 1900],
      [390, 844, 1900],
      [320, 640, 2200],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/en/download/", { waitUntil: "load" });
      await expect(page.getByTestId("download-rows")).toBeVisible();
      expect(await pageHeight(page), `height at ${width}px`).toBeLessThanOrEqual(limit);
      const sideways = await page.getByTestId("app-shell-body-slot").evaluate((host) => host.scrollWidth - host.clientWidth);
      expect(sideways, `sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
    }
    const tabs = page.getByTestId("site-tabs-own").getByRole("link");
    await expect(tabs).toHaveText(["Overview", "Download", "Changelog", "Guide"]);
    await expect(page.getByTestId("site-tabs-own").locator('[aria-current="page"]')).toHaveText("Download");
  });

  test("with scripts off, links every file and opens each row by keyboard to its full hashes", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/");
    expect(await rowOrder(page)).toEqual(ROW_ORDER);
    await expect(page.getByTestId("download-lead-dmg")).toBeVisible();
    await expect(page.locator('a[data-testid^="download-file-"]')).toHaveCount(RELEASE_HASHES.length);
    const summaries = page.locator('[data-testid="download-rows"] summary');
    for (let index = 0; index < (await summaries.count()); index += 1) await summaries.nth(index).press("Enter");
    const hashes = page.getByTestId("download-check-hash");
    await expect(hashes).toHaveText(RELEASE_HASHES);
    for (let index = 0; index < RELEASE_HASHES.length; index += 1) await expect(hashes.nth(index)).toBeVisible();
    await context.close();
  });

  test("opens the row a link names and leaves the others closed", async ({ page }) => {
    await page.goto("/en/download/#windows", { waitUntil: "load" });
    await expect(page.getByTestId("download-check-windows")).toBeVisible();
    await expect(page.getByTestId("download-row-windows")).toBeInViewport();
    await expect(page.locator('[data-testid="download-rows"] details[open]')).toHaveCount(1);
  });

  test("keeps the picture's frame and says what it showed when the picture does not load", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    const frame = page.getByTestId("download-picture");
    await expect.poll(() => frame.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    const height = (await frame.boundingBox())!.height;
    await page.route("**/gateway/hero-window.*", (route) => route.fulfill({ status: 404 }));
    await page.reload({ waitUntil: "load" });
    const picture = frame.getByRole("img", { name: /Meaning write safety/ });
    await expect(picture).toBeVisible();
    // The alt stands inside the frame, not where the crop would have put it.
    await expect.poll(async () => (await picture.boundingBox())!.x >= (await frame.boundingBox())!.x).toBe(true);
    expect(Math.abs((await frame.boundingBox())!.height - height)).toBeLessThanOrEqual(1);
  });

  test("forwards an old landing section link to the overview before the files page paints", async ({ page }) => {
    // Each document on /download records its first paint; the forward must leave before one.
    await page.addInitScript(() => {
      if (!location.pathname.endsWith("/download/")) return;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) sessionStorage.setItem("download-painted", entry.name);
      }).observe({ type: "paint", buffered: true });
    });
    await page.goto("/en/download/");
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("download-painted")), { message: "the probe saw no paint on a plain load" }).not.toBeNull();
    await page.evaluate(() => sessionStorage.removeItem("download-painted"));

    // A link from elsewhere loads the page; from /download itself `#faq` would only scroll.
    await page.goto("about:blank");
    await page.goto("/en/download/#faq");
    await expect(page).toHaveURL(/\/en\/overview\/#leaves$/);
    await page.waitForLoadState("load");
    expect(await page.evaluate(() => sessionStorage.getItem("download-painted"))).toBeNull();
  });

  test("crosses to another tab with a view transition only while motion is allowed", async ({ browser }) => {
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      const context = await browser.newContext({ reducedMotion, viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      // The arriving page's `pagereveal` carries the cross-document transition, or none when it was skipped.
      await page.addInitScript(() => {
        addEventListener("pagereveal", (event) => {
          (window as unknown as { revealedWith?: boolean }).revealedWith = Boolean((event as Event & { viewTransition?: unknown }).viewTransition);
        });
      });
      await page.goto("/en/download/", { waitUntil: "load" });
      await page.getByTestId("gateway-nav-changelog").click();
      await expect(page).toHaveURL(/\/en\/changelog\/$/);
      await page.waitForFunction(() => "revealedWith" in window);
      const revealedWith = await page.evaluate(() => (window as unknown as { revealedWith: boolean }).revealedWith);
      expect(revealedWith, reducedMotion).toBe(reducedMotion === "no-preference");
      await context.close();
    }
  });

  test("names SignPath Foundation and reaches the code signing policy from the Windows row and from the overview footer", async ({ page }) => {
    await page.goto("/en/download/");
    await expect(page.getByTestId("download-row-windows")).toContainText("unsigned");
    await page.getByTestId("download-details-windows").locator("summary").click();
    const note = page.getByTestId("download-windows-signing");
    await expect(note).toContainText("SignPath Foundation");
    await note.getByRole("link").click();
    await expect(page).toHaveURL(/\/en\/guide\/code-signing\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Code signing policy" })).toBeVisible();

    await page.goto("/en/overview/");
    await page.getByTestId("download-footer-code-signing").click();
    await expect(page).toHaveURL(/\/en\/guide\/code-signing\/$/);
  });
});
