import { expect, test, type Page } from "@playwright/test";

import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from "../../../src/views/download/model/macos-release.generated";
import enDownload from "../../../messages/en/download.json" with { type: "json" };
import jaDownload from "../../../messages/ja/download.json" with { type: "json" };
import koDownload from "../../../messages/ko/download.json" with { type: "json" };
import zhDownload from "../../../messages/zh/download.json" with { type: "json" };
import { OPENINGS } from "../../../src/views/download/lib/scene/openings";
import { waitFrames } from "../settle";
import { ON_A_MAC, ON_A_PHONE, ON_LINUX_X64, ON_WINDOWS } from "../browsers-of-each-system";

/**
 * `/download` as the website serves it: one release's files, their full hashes and the commands to check
 * them, under the four site tabs, below a first screen that opens on one of four
 * drawn scenes and the app's own window with a task that ends in it. A phone gets one story its finger
 * moves and a button that sends the page to a computer.
 * What the first screen must hold without a scroll, and what stays with scripts off (every file a
 * button in one order whatever the guess), are measured.
 */

const PHONE = { width: 393, height: 659 };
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
const badlyPlacedWords = (page: Page, testId: "download-opening" | "download-phone-story") =>
  page.getByTestId(testId).evaluate((opening) => {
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

  test.describe("on a phone", () => {
    /** Moves the finger's page to a share of the story, from 0 to 1. */
    const toShare = (page: Page, share: number) =>
      page.getByTestId("download-phone-story").evaluate((story, at) => {
        let host = story.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(host).overflowY)) host = host.parentElement!;
        host.scrollTop = at * (story.clientHeight - host.clientHeight);
      }, share);
    const seenWords = (page: Page) =>
      page.getByTestId("download-phone-story").getByRole("heading", { includeHidden: true }).evaluateAll((all) => all.flatMap((each) => (Number(getComputedStyle(each.parentElement!).opacity) > 0.9 ? [each.textContent!] : [])));

    test("tells the receipt's story as the page moves, fetches no other scene, and keeps every word on the screen", async ({ browser }) => {
      await Promise.all(
        ([["ko", 393, 659], ["en", 375, 553], ["ja", 360, 640], ["zh", 430, 740]] as const).map(async ([locale, width, height]) => {
          const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: ON_A_PHONE });
          const page = await context.newPage();
          const drawn: string[] = [];
          page.on("request", (request) => void (/\/assets\/(map|word|compass)-[\w-]{8}\.(js|css)|\/opening\/scenes\/(map|word|compass)/.test(request.url()) && drawn.push(request.url())));
          const { phone } = { ko: koDownload, en: enDownload, ja: jaDownload, zh: zhDownload }[locale];
          await page.goto(`/${locale}/download/?scene=compass`, { waitUntil: "load" });
          await expect(page.getByTestId("download-phone-stage").locator("canvas")).toBeVisible();
          await expect(page.getByTestId("download-opening")).toBeHidden();
          await expect(page.getByTestId("download-window")).toBeHidden();
          for (const [share, words] of [[0, phone.title], [0.55, phone.left.title], [1, phone.computer.title]] as const) {
            await toShare(page, share);
            await expect.poll(() => seenWords(page), `${locale} at ${share}`).toEqual([words]);
            expect.soft(await badlyPlacedWords(page, "download-phone-story"), `${locale} at ${share}`).toEqual([]);
          }
          const [card, dock] = await Promise.all(["download-phone-card", "download-dock-send"].map((id) => page.getByTestId(id).boundingBox()));
          await expect(page.getByTestId("download-phone-card")).toHaveCSS("opacity", "1");
          expect.soft(card!.y + card!.height, `${locale}: the card under the button`).toBeLessThanOrEqual(dock!.y);
          expect.soft(dock!.y + dock!.height, `${locale}: the button`).toBeLessThanOrEqual(height);
          expect(drawn, "a scene no phone shows was fetched").toEqual([]);
          await context.close();
        }),
      );
    });

    test("sends the page to a computer: through the share sheet, or by copying where there is none", async ({ browser }) => {
      const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, userAgent: ON_A_PHONE, permissions: ["clipboard-read", "clipboard-write"] });
      const page = await context.newPage();
      const shareWith = (share: string) => page.evaluate((how) => {
        const shared: unknown[] = [];
        Object.assign(window, { shared });
        const answer = { sent: async (what: unknown) => void shared.push(what), closed: async () => { throw new DOMException("", "AbortError"); }, none: undefined }[how];
        Object.defineProperty(navigator, "share", { value: answer, configurable: true });
      }, share);
      let codeComes = () => {};
      const code = new Promise<void>((resolve) => (codeComes = resolve));
      await page.route("**/assets/*.js", async (route) => { await code; await route.continue(); });
      await page.goto("/en/download/?scene=map#files", { waitUntil: "commit" });
      const send = page.getByTestId("download-dock-send");
      const address = new URL("/en/download/", page.url()).href;
      const shared = () => page.evaluate(() => (window as unknown as { shared: { url: string }[] }).shared.map(({ url }) => url));

      await shareWith("sent");
      await send.click();
      codeComes();
      await expect.poll(shared, "a press that came before the page's code").toEqual([address]);
      await send.click();
      await expect.poll(shared).toEqual([address, address]);
      await shareWith("closed");
      await send.click();
      await expect(send).toHaveText(enDownload.phone.send);
      await shareWith("none");
      await send.click();
      await expect(send).toHaveText(enDownload.phone.sent);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
      await context.close();
    });

    test("keeps the site's pages in one menu, which Escape and a press beside it close", async ({ browser }) => {
      const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, userAgent: ON_A_PHONE });
      const page = await context.newPage();
      await page.goto("/en/download/", { waitUntil: "load" });
      const menu = page.getByTestId("site-menu");
      const guide = menu.getByTestId("gateway-tab-guide");
      await menu.locator("summary").click();
      await expect(guide).toBeVisible();
      // It opens without the page's code, which must still know of it once it has come.
      await expect(page.getByTestId("download-phone-stage").locator("canvas")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(guide).toBeHidden();
      await menu.locator("summary").click();
      await page.getByTestId("download-phone-story").click({ position: { x: 200, y: 560 } });
      await expect(guide).toBeHidden();
      await menu.locator("summary").click();
      await guide.click();
      await expect(page).toHaveURL(/\/en\/guide\/$/);
      await context.close();
    });

    test("folds what a phone cannot use, and an address that points into a fold opens it", async ({ browser }) => {
      const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, userAgent: ON_A_PHONE });
      const page = await context.newPage();
      await page.goto("/en/download/", { waitUntil: "load" });
      await expect(page.getByTestId("download-file-dmg")).toBeHidden();
      await expect(page.getByTestId("download-parts")).toBeHidden();
      await page.getByRole("button", { name: enDownload.files.differs.title }).click();
      await expect(page.getByTestId("download-parts")).toBeVisible();
      await page.goto("/en/download/?from=overview#files", { waitUntil: "load" });
      await expect(page.getByTestId("download-file-dmg")).toBeVisible();
      await context.close();
    });

    test("stands still, whole, when the visitor asked for less motion", async ({ browser }) => {
      const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, userAgent: ON_A_PHONE, reducedMotion: "reduce" });
      const page = await context.newPage();
      await page.goto("/ko/download/", { waitUntil: "load" });
      await expect(page.getByTestId("download-phone-stage").locator("canvas")).toBeVisible();
      expect(await seenWords(page)).toEqual([koDownload.phone.title, koDownload.phone.left.title, koDownload.phone.computer.title]);
      await expect(page.getByTestId("download-phone-card")).toHaveCSS("opacity", "1");
      await context.close();
    });
  });

  test.describe("kept by the browser from a version whose files are gone", () => {
    const ENTRY = /\/assets\/index-[^"]+\.js/;
    const gone = (page: Page, files: RegExp) => page.route(files, (route) => route.fulfill({ status: 404, body: "" }));

    test("fetches itself again and shows its picture", async ({ page }) => {
      let asked = 0;
      await page.route("**/ko/download/*", async (route) => {
        asked += 1;
        const answer = await route.fetch();
        await (asked > 1 ? route.fulfill({ response: answer }) : route.fulfill({ response: answer, body: (await answer.text()).replaceAll(new RegExp(ENTRY, "g"), "/assets/index-older.js") }));
      });
      await gone(page, /index-older\.js/);
      await page.goto("/ko/download/?scene=receipt");
      await expect(page.getByTestId("download-stage").locator("canvas")).toBeVisible();
      await expect(page.getByTestId("download-stage-play")).toBeVisible();
    });

    test("does so when only the picture is gone, and once: a server that answers with the same page again is left alone", async ({ page }) => {
      let opened = 0;
      page.on("domcontentloaded", () => (opened += 1));
      await gone(page, /\/assets\/receipt-/);
      // The page asked for by script is a newer one each time; the one the browser then opens is not.
      await page.route("**/ko/download/", async (route) =>
        route.request().resourceType() === "fetch" ? route.fulfill({ contentType: "text/html", body: "<!doctype html>" }) : route.continue(),
      );
      await page.goto("/ko/download/?scene=receipt");
      await expect.poll(() => opened).toBe(2);
      const another = page.getByTestId("download-stage-another");
      await page.evaluate(() => localStorage.setItem("atlas.site.opening", "receipt"));
      await expect(another).toBeVisible();
      expect(opened).toBe(2);
    });

    test("keeps no empty place for a picture that does not come, and brings the next one", async ({ page }) => {
      await gone(page, /\/assets\/receipt-/);
      await page.goto("/ko/download/?scene=receipt");
      const opening = page.getByTestId("download-opening");
      await expect(opening).toHaveAttribute("data-picture", "missing");
      expect((await opening.boundingBox())!.height).toBeLessThan(560);
      await page.getByTestId("download-stage-another").click();
      await expect(page.getByTestId("download-stage").locator("canvas")).toBeVisible();
      expect((await opening.boundingBox())!.height).toBeGreaterThan(760);
    });
  });

  test("ends the task in the app's window once it is seen, and plays it again on a press", async ({ page }) => {
    await page.goto("/en/download/", { waitUntil: "load" });
    const shown = page.getByTestId("download-window");
    await expect(shown).toHaveAttribute("data-played", "waits");
    // The page's code may still change what stands above it, and move it off the screen again.
    await expect(async () => {
      await shown.scrollIntoViewIfNeeded();
      await expect(shown).not.toHaveAttribute("data-played", "waits", { timeout: 500 });
    }).toPass();
    await expect(shown).toHaveAttribute("data-played", "over", { timeout: 15_000 });
    await page.getByTestId("download-window-replay").click();
    await expect(shown).toHaveAttribute("data-played", "plays");
  });

  test("stands the app's window up for who jumps over it to the files", async ({ page }) => {
    await page.goto("/en/download/#files", { waitUntil: "load" });
    await expect(page.getByTestId("download-window")).toHaveCSS("transform", "none");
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
