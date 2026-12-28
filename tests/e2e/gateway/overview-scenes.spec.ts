import { expect, test, type Page } from "@playwright/test";

/**
 * The Overview tells its story in scenes: each plays when the visitor comes to it, the question of the
 * waiting task, the parts of the map and the Git screen's ticks answer, and the small ones take turns.
 */

const LOCALES = ["en", "ko", "ja", "zh"];
const LAPTOP = { width: 1440, height: 900 };

async function open(page: Page, path: string, viewport: { width: number; height: number } = LAPTOP) {
  await page.setViewportSize(viewport);
  await page.goto(path, { waitUntil: "load" });
  await expect(page.getByTestId("overview-start").locator("h1")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const comeTo = (page: Page, testId: string) => page.getByTestId(testId).evaluate((part) => part.scrollIntoView({ block: "center" }));

test("a scene is fetched only as the visitor nears it, and then plays to its end by itself", async ({ page }) => {
  await open(page, "/en/overview/");
  await expect(page.getByTestId("overview-play-start")).toHaveText("Play again", { timeout: 15_000 });
  const git = page.getByTestId("overview-stage-git");
  await expect(git).toBeEmpty();
  await comeTo(page, "overview-stage-git");
  await expect(git).not.toBeEmpty();
  await expect(page.getByTestId("overview-play-git")).toHaveText("Play again", { timeout: 15_000 });
  await expect(git).toHaveAttribute("aria-label", /\S/);
});

test("the waiting question answers a press and a key, and can be asked again", async ({ page }) => {
  await open(page, "/en/overview/");
  await comeTo(page, "overview-stage-wait");
  const stage = page.getByTestId("overview-stage-wait");
  const again = page.getByTestId("overview-play-wait");
  await expect(again).toHaveText("Play again", { timeout: 15_000 });

  const { height } = (await page.getByTestId("overview-wait").boundingBox())!;
  await stage.getByText("Allow once", { exact: true }).click();
  await expect(stage.getByText("Allowed once", { exact: true })).toBeVisible();
  await expect(again).toHaveText("Play again", { timeout: 15_000 });
  expect((await page.getByTestId("overview-wait").boundingBox())!.height, "an answer moved what stands below it").toBe(height);

  await again.click();
  await expect(again).toHaveText("Play again", { timeout: 15_000 });
  await stage.locator('[data-act="deny"]').focus();
  await page.keyboard.press("Enter");
  await expect(stage.getByText("Denied", { exact: true })).toBeVisible();
});

test("a part of the map answers a key with everything that uses it", async ({ page }) => {
  await open(page, "/en/overview/");
  await comeTo(page, "overview-stage-map");
  await expect(page.getByTestId("overview-play-map")).toHaveText("Play again", { timeout: 15_000 });
  const stage = page.getByTestId("overview-stage-map");
  await stage.getByRole("button", { name: /^Orders\. / }).focus();
  // The catalog stands outside the picture, so the card names it.
  await expect(stage.getByText("Product Reviews")).toBeVisible();
  await expect(stage.getByText("Another task also changed Payments")).toBeHidden();
  await stage.getByRole("button", { name: /^Payments\. / }).focus();
  await expect(stage.getByText("Another task also changed Payments")).toBeVisible();
});

test("the Git scene commits only what is ticked", async ({ page }) => {
  await open(page, "/en/overview/");
  await comeTo(page, "overview-stage-git");
  await expect(page.getByTestId("overview-play-git")).toHaveText("Play again", { timeout: 15_000 });
  const stage = page.getByTestId("overview-stage-git");
  await stage.getByRole("checkbox", { name: /shipping-fee\.md/ }).press("Space");
  await stage.getByRole("button", { name: "Commit 2 files" }).press("Enter");
  await expect(stage.getByText("2 unpushed commits")).toBeVisible();
  await expect(stage.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByTestId("overview-play-git")).toBeFocused();
});

test("of the nine small scenes at most three move at once, and all of them reach their end", async ({ page }) => {
  // Tall enough to see all nine at once, so only the turns hold them back.
  await open(page, "/en/overview/", { width: 1440, height: 1300 });
  await page.evaluate(() => {
    const most = { now: 0 };
    Object.assign(window, { __mostMoving: most });
    const before = new Map<Element, string>();
    const look = () => {
      let moving = 0;
      for (const tile of document.querySelectorAll('[data-testid="overview-tiles"] li')) {
        const drawn = tile.innerHTML;
        if (before.has(tile) && before.get(tile) !== drawn) moving += 1;
        before.set(tile, drawn);
      }
      most.now = Math.max(most.now, moving);
      requestAnimationFrame(look);
    };
    // The frames before the first one is drawn build the tiles; they are not movement.
    setTimeout(() => requestAnimationFrame(look), 0);
  });
  await comeTo(page, "overview-tiles");
  await expect(page.getByTestId("overview-tiles").locator("li")).toHaveCount(9);
  const all = page.getByTestId("overview-play-tiles");
  await expect(all).toHaveText("Play all again", { timeout: 60_000 });
  await page.evaluate(() => { (window as unknown as { __mostMoving: { now: number } }).__mostMoving.now = 0; });
  await all.click();
  await expect(all).not.toHaveText("Play all again");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.evaluate(() => { (window as unknown as { __mostMoving: { now: number } }).__mostMoving.now = 0; });
  await expect(all).toHaveText("Play all again", { timeout: 60_000 });
  const most = await page.evaluate(() => (window as unknown as { __mostMoving: { now: number } }).__mostMoving.now);
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThanOrEqual(3);
});

for (const locale of LOCALES) {
  test(`${locale}: the claim, the file and the whole first scene stand in a 1440x900 window`, async ({ page }) => {
    await open(page, `/${locale}/overview/`);
    for (const id of ["overview-hero-others", "overview-stage-start"]) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
    await expect(page.locator("h1")).toBeInViewport({ ratio: 1 });
  });
}

test("an old link to a removed section lands on the section that holds it now", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  for (const [from, to, section] of [
    ["/en/download/#faq", /\/en\/overview\/#leaves$/, "overview-leaves"],
    ["/en/overview/#refund", /\/en\/overview\/#wait$/, "overview-wait"],
    ["/en/overview/#overlap", /\/en\/overview\/#map$/, "overview-map"],
    ["/en/overview/#teach", /\/en\/overview\/#teach$/, "overview-tile-teach"],
    ["/en/overview/#steps", /\/en\/overview\/#map$/, "overview-map"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(from);
    await expect(page).toHaveURL(to);
    await expect(page.getByTestId(section)).toBeInViewport();
  }
});

test("a scene that cannot come takes its place away and leaves its words", async ({ page }) => {
  // The page's own file is let through; every scene is a file the page asks for later.
  await page.route(/\/assets\/review-.*\.js$/, (route) => route.abort());
  await open(page, "/en/overview/");
  await comeTo(page, "overview-review");
  await expect(page.getByTestId("overview-stage-review")).toBeHidden();
  await expect(page.getByTestId("overview-review").locator("h2")).toBeVisible();
  await expect(page.getByTestId("overview-play-review")).toHaveCount(0);
});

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
