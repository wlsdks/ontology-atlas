import { expect, test, type Page } from "@playwright/test";

import { MACOS_RELEASE, WINDOWS_RELEASE } from "../../../src/views/download/model/macos-release.generated";

/**
 * `/download` as the website serves it: one release's files, their full hashes and the commands to check
 * them, under the four site tabs. The spec's height falsifier (at most 2000px at 1440×900) and its
 * recovery promise (every card in one order whatever the guess, all of it with scripts off) are measured.
 */

const LINUX_X64 = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CARD_ORDER = ["download-card-mac", "download-card-windows", "download-card-linux"];
const RELEASE_HASHES = [...MACOS_RELEASE.assets, ...(WINDOWS_RELEASE.tag === MACOS_RELEASE.tag ? WINDOWS_RELEASE.assets : [])].map(
  (asset) => asset.sha256,
);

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

const cardOrder = (page: Page) =>
  page.locator('[data-testid^="download-card-"]:not([data-testid$="-missing"])').evaluateAll((cards) => cards.map((card) => card.getAttribute("data-testid")));

test.describe("the download page", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("stays within 2000px at 1440×900 and marks the Download tab as the current page", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    await expect(page.getByTestId("download-check")).toBeVisible();
    const height = await pageHeight(page);
    console.log(`download page height at 1440x900: ${height}px`);
    expect(height).toBeLessThanOrEqual(2000);
    const tabs = page.getByTestId("site-tabs-bar").getByRole("link");
    await expect(tabs).toHaveText(["Overview", "Download", "Changelog", "Guide"]);
    await expect(page.getByTestId("site-tabs-bar").locator('[aria-current="page"]')).toHaveText("Download");
  });

  test("with scripts off, holds every card, the Mac mark and every full hash", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/");
    expect(await cardOrder(page)).toEqual(CARD_ORDER);
    await expect(page.locator("[data-this-computer]")).toHaveAttribute("data-testid", "download-card-mac");
    await expect(page.getByTestId("download-file-table").getByTestId("download-file-sha256")).toHaveText(RELEASE_HASHES);
    await expect(page.getByTestId("download-shell-commands")).toContainText("shasum -a 256");
    await context.close();
  });

  test("keeps every card and file in the same order when the guess is Linux", async ({ browser }) => {
    const context = await browser.newContext({ userAgent: LINUX_X64, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/", { waitUntil: "load" });
    await expect(page.locator("[data-this-computer]")).toHaveAttribute("data-testid", "download-card-linux");
    expect(await cardOrder(page)).toEqual(CARD_ORDER);
    for (const hash of RELEASE_HASHES) await expect(page.getByTestId("download-file-table")).toContainText(hash);
    await expect(page.getByTestId("download-file-dmg")).toBeVisible();
    await context.close();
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
    await expect(page).toHaveURL(/\/en\/overview\/#faq$/);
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
});
