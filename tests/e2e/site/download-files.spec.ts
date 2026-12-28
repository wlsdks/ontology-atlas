import { expect, test, type Page } from "@playwright/test";

import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from "../../../src/views/download/model/macos-release.generated";
import { ON_A_MAC, ON_LINUX_X64, ON_WINDOWS } from "../browsers-of-each-system";

/**
 * `/download` as the website serves it: one release's files, their full hashes and the commands to check
 * them, under the four site tabs. The spec's height falsifier (at most 2000px at 1440×900) and its
 * recovery promise (every file a button in one order whatever the guess, all of it with scripts off) are measured.
 */

const CELL_ORDER = ["download-cell-mac", "download-cell-windows", "download-cell-linux"];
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

const cellOrder = (page: Page) => page.locator('[data-testid^="download-cell-"]').evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-testid")));

/** Every file button's top and height: one line of buttons means one pair. */
const buttonBoxes = (page: Page) =>
  page.locator('a[data-testid^="download-file-"]').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { top, height } = button.getBoundingClientRect();
      return `${Math.round(top)} ${Math.round(height)}`;
    }),
  );

/** The file check is folded, because no install needs it. */
const openFileCheck = (page: Page) => page.getByTestId("download-check").locator("summary").click();

test.describe("the download page", () => {
  test.use({ viewport: { width: 1440, height: 900 }, userAgent: ON_A_MAC });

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

  test("with scripts off, holds every file, the Mac mark and every panel stacked with its full hashes", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/");
    expect(await cellOrder(page)).toEqual(CELL_ORDER);
    await expect(page.locator("[data-this-computer]")).toHaveAttribute("data-testid", "download-cell-mac");
    await expect(page.locator('a[data-testid^="download-file-"]')).toHaveCount(RELEASE_HASHES.length);
    await openFileCheck(page);
    for (const shell of ["mac", "windows", "linux"]) await expect(page.getByTestId(`download-check-panel-${shell}`)).toBeVisible();
    await expect(page.getByTestId("download-shell")).toHaveCount(0);
    await expect(page.getByTestId("download-check-hash")).toHaveText(RELEASE_HASHES);
    await expect(page.getByTestId("download-check-panel-mac")).toContainText("shasum -a 256");
    await context.close();
  });

  test("keeps every file in place when the guess is Linux, and shows the Linux panel alone", async ({ browser }) => {
    const context = await browser.newContext({ userAgent: ON_LINUX_X64, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/", { waitUntil: "load" });
    await expect(page.locator("[data-this-computer]")).toHaveAttribute("data-testid", "download-cell-linux");
    expect(await cellOrder(page)).toEqual(CELL_ORDER);
    await expect(page.getByTestId("download-file-dmg")).toBeVisible();
    await openFileCheck(page);
    await expect(page.getByTestId("download-check-panel-linux")).toBeVisible();
    await expect(page.getByTestId("download-check-panel-mac")).toBeHidden();
    await page.getByTestId("download-shell-mac").click();
    await expect(page.getByTestId("download-check-panel-mac")).toContainText(RELEASE_HASHES[0]!);
    await context.close();
  });

  test("keeps every file button on one line at one height at 1440px", async ({ page }) => {
    await page.goto("/ko/download/", { waitUntil: "load" });
    await expect(page.getByTestId("download-file-dmg")).toBeVisible();
    const boxes = await buttonBoxes(page);
    expect(boxes.length).toBeGreaterThan(1);
    expect(new Set(boxes).size, `file button tops and heights ${boxes.join(", ")}`).toBe(1);
  });

  test("shows what Atlas is, every file and the whole window without a scroll at 1440×900, in every language", async ({ page }) => {
    for (const locale of ["en", "ko", "ja", "zh"]) {
      await page.goto(`/${locale}/download/`, { waitUntil: "load" });
      const foot = await page.getByTestId("download-report").evaluate((picture) => picture.parentElement!.getBoundingClientRect().bottom);
      expect.soft(Math.round(foot), locale).toBeLessThanOrEqual(900);
    }
  });

  test("fills the visitor's own files alone, and keeps each label clear of its size", async ({ browser }) => {
    for (const [userAgent, own] of [[ON_A_MAC, ["dmg"]], [ON_WINDOWS, ["exe"]], [ON_LINUX_X64, ["deb", "rpm", "appimage"]]] as const) {
      const release = { dmg: MACOS_RELEASE, exe: WINDOWS_RELEASE }[own[0] as string] ?? LINUX_RELEASE;
      // A release may lack a system's files; the page then says so and has none to fill.
      if (!release.published || release.tag !== MACOS_RELEASE.tag) continue;
      const context = await browser.newContext({ userAgent, viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      for (const locale of ["en", "ko", "ja", "zh"]) {
        await page.goto(`/${locale}/download/`, { waitUntil: "load" });
        const accent = await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement("i"));
          probe.style.backgroundColor = "var(--color-indigo-brand)";
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        });
        const filled = () =>
          page.locator('a[data-testid^="download-file-"]').evaluateAll(
            (buttons, color) => buttons.filter((button) => getComputedStyle(button).backgroundColor === color).map((button) => button.getAttribute("data-testid")),
            accent,
          );
        // The served page fills the Mac's file; the visitor's own is filled once scripts run.
        await expect.poll(filled, { message: locale }).toEqual(own.map((format) => `download-file-${format}`));
        for (const [width, textSize] of [[768, "100%"], [1280, "100%"], [1366, "100%"], [768, "200%"], [1280, "200%"]] as const) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, textSize);
          const gaps = await page.locator('a[data-testid="download-file-dmg"], a[data-testid="download-file-exe"]').evaluateAll((buttons) =>
            buttons.map((button) => {
              const edges = (text: Node) => {
                const range = document.createRange();
                range.selectNodeContents(text);
                return range.getBoundingClientRect();
              };
              const [, label, size] = button.querySelectorAll("span");
              const [words, figure] = [edges(label!), edges(size!)];
              // In large text the size drops to a line of its own.
              return figure.top >= words.bottom - 1 ? 12 : Math.round(figure.left - words.right);
            }),
          );
          expect.soft(Math.min(...gaps), `${locale} at ${width}, text ${textSize}: ${gaps.join(", ")}`).toBeGreaterThanOrEqual(12);
          const spilling = await page.locator('a[data-testid^="download-file-"]').evaluateAll((buttons) =>
            buttons.filter((button) => button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight).map((button) => button.getAttribute("data-testid")),
          );
          expect.soft(spilling, `${locale} at ${width}, text ${textSize}`).toEqual([]);
        }
      }
      await context.close();
    }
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

  test("names SignPath Foundation and reaches the code signing policy from the Windows facts and from the overview footer", async ({ page }) => {
    await page.goto("/en/download/");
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
