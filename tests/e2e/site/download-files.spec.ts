import { expect, test, type Page } from "@playwright/test";

import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from "../../../src/views/download/model/macos-release.generated";
import { ON_A_MAC, ON_LINUX_X64 } from "../browsers-of-each-system";

/**
 * `/download` as the website serves it: one release's files, their full hashes and the commands to check
 * them, under the four site tabs. The spec's height falsifier (at most 2000px at 1440×900) and its
 * recovery promise (every row in one order whatever the guess, all of it with scripts off) are measured.
 */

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

/** Each row's first file button, measured from its row's top; equal offsets mean the buttons line up. */
const buttonOffsets = (page: Page) =>
  page.locator('[data-testid^="download-row-"]:has(a[data-testid^="download-file-"])').evaluateAll((rows) =>
    rows.map((row) => Math.round(row.querySelector('a[data-testid^="download-file-"]')!.getBoundingClientRect().top - row.getBoundingClientRect().top)),
  );

test.describe("the download page", () => {
  test.use({ viewport: { width: 1440, height: 900 }, userAgent: ON_A_MAC });

  test("stays within 2000px at 1440×900 and marks the Download tab as the current page", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    await expect(page.getByTestId("download-check")).toBeVisible();
    // The prerendered page stacks every system's panel; the shell picker marks the moment one stays.
    await expect(page.getByTestId("download-shell")).toBeVisible();
    const height = await pageHeight(page);
    console.log(`download page height at 1440x900: ${height}px`);
    expect(height).toBeLessThanOrEqual(2000);
    const tabs = page.getByTestId("site-tabs-bar").getByRole("link");
    await expect(tabs).toHaveText(["Overview", "Download", "Changelog", "Guide"]);
    await expect(page.getByTestId("site-tabs-bar").locator('[aria-current="page"]')).toHaveText("Download");
  });

  test("with scripts off, holds every row, the Mac mark and every panel stacked with its full hashes", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/");
    expect(await rowOrder(page)).toEqual(ROW_ORDER);
    await expect(page.locator("[data-this-computer]")).toHaveAttribute("data-testid", "download-row-mac");
    for (const shell of ["mac", "windows", "linux"]) await expect(page.getByTestId(`download-check-panel-${shell}`)).toBeVisible();
    await expect(page.getByTestId("download-shell")).toHaveCount(0);
    await expect(page.getByTestId("download-check-hash")).toHaveText(RELEASE_HASHES);
    await expect(page.getByTestId("download-check-panel-mac")).toContainText("shasum -a 256");
    await context.close();
  });

  test("keeps every row and file in place when the guess is Linux, and shows the Linux panel alone", async ({ browser }) => {
    const context = await browser.newContext({ userAgent: ON_LINUX_X64, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/", { waitUntil: "load" });
    await expect(page.locator("[data-this-computer]")).toHaveAttribute("data-testid", "download-row-linux");
    expect(await rowOrder(page)).toEqual(ROW_ORDER);
    await expect(page.getByTestId("download-file-dmg")).toBeVisible();
    await expect(page.getByTestId("download-check-panel-linux")).toBeVisible();
    await expect(page.getByTestId("download-check-panel-mac")).toBeHidden();
    await page.getByTestId("download-shell-mac").click();
    await expect(page.getByTestId("download-check-panel-mac")).toContainText(RELEASE_HASHES[0]!);
    await context.close();
  });

  test("lines up every row's first file button at 1440px", async ({ page }) => {
    await page.goto("/ko/download/", { waitUntil: "load" });
    await expect(page.getByTestId("download-file-dmg")).toBeVisible();
    const offsets = await buttonOffsets(page);
    expect(offsets.length).toBeGreaterThan(1);
    expect(new Set(offsets).size, `first file button offsets ${offsets.join(", ")}`).toBe(1);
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
    await page.getByTestId("download-install-windows").getByText("Install and update").click();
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
