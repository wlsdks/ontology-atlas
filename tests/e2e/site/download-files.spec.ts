import { expect, test, type Page } from "@playwright/test";

import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from "../../../src/views/download/model/macos-release.generated";
import enDownload from "../../../messages/en/download.json" with { type: "json" };
import { OPENINGS } from "../../../src/views/download/lib/scene/openings";
import { waitFrames } from "../settle";
import { ON_A_MAC, ON_LINUX_X64, ON_WINDOWS } from "../browsers-of-each-system";

/**
 * `/download` as the website serves it: one release's files, their full hashes and the commands to check
 * them, under the four site tabs, below a first screen that opens on one of four
 * drawn scenes, on a phone always the receipt, and above the app's own window with a task that ends in it.
 * What the first screen must hold without a scroll, and what stays with scripts off (every file a
 * button in one order whatever the guess), are measured.
 */

const CELL_ORDER = ["download-cell-mac", "download-cell-windows", "download-cell-linux"];
/** The page shows one release, so a system whose newest files are another release's has none here. */
const RELEASE_HASHES = [MACOS_RELEASE, WINDOWS_RELEASE, LINUX_RELEASE]
  .filter((release) => release.tag === MACOS_RELEASE.tag)
  .flatMap((release) => release.assets.map((asset) => asset.sha256));

const cellOrder = (page: Page) => page.locator('[data-testid^="download-cell-"]').evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-testid")));

/** The top and height of each system's first file button: one line of buttons means one pair. */
const firstButtons = (page: Page) =>
  page.locator('[data-testid^="download-cell-"]').evaluateAll((cells) =>
    cells.flatMap((cell) => {
      const box = cell.querySelector('a[data-testid^="download-file-"]')?.getBoundingClientRect();
      return box ? [`${Math.round(box.top)} ${Math.round(box.height)}`] : [];
    }),
  );

/** What a reader of the first screen would trip over: words on other words, and words the window cuts. */
const badlyPlacedWords = (page: Page) =>
  page.getByTestId("download-opening").evaluate((opening) => {
    const placed: { words: string; box: DOMRect }[] = [];
    const walker = document.createTreeWalker(opening, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const words = node.textContent!.trim();
      const said = node.parentElement!;
      if (!words || said.closest(".sr-only") || !said.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // Line boxes are taller than letters, so lines set close to each other are no overlap.
      for (const { x, y, width, height } of range.getClientRects()) placed.push({ words, box: new DOMRect(x, y + height * 0.2, width, height * 0.6) });
    }
    const meet = (one: DOMRect, other: DOMRect) => one.left < other.right - 1 && other.left < one.right - 1 && one.top < other.bottom - 1 && other.top < one.bottom - 1;
    return [
      ...placed.filter(({ box }) => box.left < 0 || box.right > innerWidth).map(({ words }) => `cut by the window: ${words}`),
      ...placed.flatMap((one, index) => placed.slice(index + 1).filter((other) => meet(one.box, other.box)).map((other) => `${one.words} on ${other.words}`)),
    ];
  });

/** The file check is folded, because no install needs it. */
const openFileCheck = (page: Page) => page.getByTestId("download-check").locator("summary").click();

test.describe("the download page", () => {
  test.use({ viewport: { width: 1440, height: 900 }, userAgent: ON_A_MAC });

  test("marks the Download tab as the current page", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    const tabs = page.getByTestId("site-tabs-bar").getByRole("link");
    await expect(tabs).toHaveText(["Overview", "Download", "Changelog", "Guide"]);
    await expect(page.getByTestId("site-tabs-bar").locator('[aria-current="page"]')).toHaveText("Download");
  });

  test("with scripts off, holds every file, the Mac mark and every panel stacked with its full hashes", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(enDownload.openings.map.title, { useInnerText: true });
    const opening = (await page.getByTestId("download-opening").boundingBox())!;
    expect(opening.height, "the first screen keeps a place for a picture that never comes").toBeLessThan(600);
    await expect(page.getByTestId("download-window").locator("img")).toBeVisible();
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

  test("starts every system's files on one line at 1440px", async ({ page }) => {
    await page.goto("/ko/download/", { waitUntil: "load" });
    await expect(page.getByTestId("download-file-dmg")).toBeVisible();
    const boxes = await firstButtons(page);
    expect(boxes.length).toBeGreaterThan(1);
    expect(new Set(boxes).size, `first file button tops and heights ${boxes.join(", ")}`).toBe(1);
  });

  test("shows the claim, the visitor's file and the picture's controls without a scroll at 1440×900, in every opening and language", async ({ page }) => {
    for (const locale of ["en", "ko", "ja", "zh"]) {
      for (const opening of OPENINGS) {
        await page.goto(`/${locale}/download/?scene=${opening}`, { waitUntil: "load" });
        const claim = page.getByRole("heading", { level: 1 });
        const lines = await claim.evaluate((h1) => Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)));
        expect.soft(lines, `${opening} in ${locale}: lines of the claim`).toBe(1);
        const file = (await page.getByTestId("download-hero-file").boundingBox())!;
        expect.soft(file.y + file.height, `${opening} in ${locale}: the file`).toBeLessThan(450);
        const controls = (await page.getByTestId("download-stage-play").boundingBox())!;
        expect.soft(controls.y + controls.height, `${opening} in ${locale}: the controls`).toBeLessThanOrEqual(900);
      }
    }
  });

  test("says what the file needs in three lines at most on a Windows laptop, so that the picture keeps its room", async ({ browser }) => {
    const context = await browser.newContext({ userAgent: ON_WINDOWS, viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    for (const locale of ["en", "ko", "ja", "zh"]) {
      await page.goto(`/${locale}/download/?scene=map`, { waitUntil: "load" });
      await expect(page.getByTestId("download-stage-play")).toBeVisible();
      const needs = page.locator("#download-needs");
      const lines = await needs.evaluate((p) => Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)));
      expect.soft(lines, `${locale}: lines of what the file needs`).toBeLessThanOrEqual(3);
    }
    await context.close();
  });

  // The other scenes need a window's width: on a phone their labels stood on the page's own words.
  test("shows a phone the receipt under the words, whichever opening was asked for, and then the task alone", async ({ browser }) => {
    for (const width of [390, 360]) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      const drawn: string[] = [];
      page.on("request", (request) => void (/\/assets\/(map|word|compass)-[\w-]{8}\.(js|css)|\/opening\/scenes\/(map|word|compass)/.test(request.url()) && drawn.push(request.url())));
      for (const locale of ["ko", "en", "ja", "zh"]) {
        await page.goto(`/${locale}/download/?scene=compass`, { waitUntil: "load" });
        await expect(page.getByTestId("download-stage-play")).toBeVisible();
        expect.soft(await badlyPlacedWords(page), `${locale} at ${width}`).toEqual([]);
        const [stage, others] = await Promise.all(["download-stage", "download-hero-others"].map((id) => page.getByTestId(id).boundingBox()));
        expect.soft(stage!.y, `${locale} at ${width}: the scene on the words`).toBeGreaterThanOrEqual(others!.y + others!.height);
        const shown = (await page.getByTestId("download-window").boundingBox())!;
        expect.soft(shown.width, `${locale} at ${width}`).toBe(Math.min(358, width - 32));
      }
      await expect(page.getByTestId("download-stage-another")).toBeHidden();
      expect(drawn, "a scene no phone shows was fetched").toEqual([]);
      await context.close();
    }
  });

  test("ends the task in the app's window once it is seen, and plays it again on a press", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    const shown = page.getByTestId("download-window");
    await expect(shown).toHaveAttribute("data-played", "waits");
    await shown.scrollIntoViewIfNeeded();
    await expect(shown).toHaveAttribute("data-played", "plays");
    await expect(shown).toHaveAttribute("data-played", "over", { timeout: 15_000 });
    await page.getByTestId("download-window-replay").click();
    await expect(shown).toHaveAttribute("data-played", "plays");
  });

  test("shows what decides the system first, and the rest of the parts on a press", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    await expect(page.getByTestId("download-parts").getByRole("rowheader")).toHaveCount(6);
    await expect(page.getByTestId("download-parts-more")).toBeHidden();
    await page.getByTestId("download-more-parts").locator("summary").click();
    await expect(page.getByTestId("download-parts-more").getByRole("rowheader")).toHaveCount(9);
  });

  test("never shows a Windows visitor the Mac's file while the page's code is on its way", async ({ browser }) => {
    const context = await browser.newContext({ userAgent: ON_WINDOWS, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/assets\/.*\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/en/download/", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("download-hero-others")).toBeVisible();
    await expect(page.getByTestId("download-hero-file")).toBeHidden();
    release();
    await expect(page.getByTestId("download-hero-file")).toHaveAttribute("href", /\.exe$/);
    await expect(page.getByTestId("download-hero-file")).toBeVisible();
    await context.close();
  });

  test("plays the opening it chose once, rests, and shows another on a press", async ({ page }) => {
    await page.goto("/en/download/?scene=compass", { waitUntil: "load" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(enDownload.openings.compass.title, { useInnerText: true });
    const play = page.getByTestId("download-stage-play");
    await expect(play).toHaveText(enDownload.files.opening.pause);
    await expect(play).toHaveText(enDownload.files.opening.replay, { timeout: 20_000 });
    await page.getByTestId("download-stage-another").click();
    await expect(page.getByTestId("download-stage")).toHaveAttribute("data-scene", "map");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(enDownload.openings.map.title, { useInnerText: true });
    await expect(play).toHaveText(enDownload.files.opening.pause);
  });

  // Safari leaves a style that has arrived unapplied while another is on its way, and a scene then measures an unstyled stage.
  test("stages no picture while a style is on its way", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/assets\/compass-.*\.css$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/en/download/?scene=word", { waitUntil: "load" });
    const another = page.getByTestId("download-stage-another");
    const asked = page.waitForRequest(/\/assets\/compass-.*\.css$/);
    await another.click();
    await asked;
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    const arrived = page.waitForResponse(/\/assets\/map-.*\.css$/);
    await another.click();
    await arrived;
    await waitFrames(page, 10);
    await expect(page.getByTestId("download-stage").locator("canvas")).toHaveCount(0);
    release();
    await expect(page.getByTestId("download-stage-play")).toBeVisible();
  });

  test("never opens twice on the same picture", async ({ page }) => {
    let last = "";
    for (let visit = 0; visit < 6; visit += 1) {
      await page.goto("/en/download/", { waitUntil: "domcontentloaded" });
      const opening = (await page.locator("html").getAttribute("data-opening"))!;
      expect(OPENINGS).toContain(opening);
      expect(opening).not.toBe(last);
      last = opening;
    }
  });

  test("stands on the finished picture when the visitor asked for less motion", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/en/download/?scene=receipt", { waitUntil: "load" });
    await expect(page.getByTestId("download-stage-play")).toHaveText(enDownload.files.opening.replay);
    await expect(page.getByTestId("download-stage")).toContainText(enDownload.openings.receipt.leftWhat);
    await context.close();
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
    await expect(page).toHaveURL(/\/en\/guide\/trust\/$/);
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
