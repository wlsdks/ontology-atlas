import { expect, test, type Page } from "@playwright/test";
import { ON_A_MAC } from "../browsers-of-each-system";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { setTextSize, SMALLEST_WINDOW, TEXT_SIZES } from "../page-fit";
import { waitForPageSettled } from "../settle";

/*
 * No reference value is pinned: each arrival is compared with the first one, and the
 * list destinations are compared with each other.
 */

const DESTINATIONS = [
  { id: "library", url: /\/library\// },
  { id: "changes", url: /\/changes\// },
  { id: "architecture", url: /\/architecture\// },
  { id: "map", url: /\/topology\// },
] as const;

const TITLE_ROUTES = [
  "/ko/library/",
  "/ko/docs/",
  "/ko/architecture/",
  "/ko/projects/",
  "/ko/agents/",
  "/ko/agents/?tab=mcp",
  "/ko/agents/?tab=models",
  "/ko/automations/",
  "/ko/git/",
] as const;

async function readIndicator(page: Page) {
  return page.evaluate(() => {
    const indicator = document.querySelector<HTMLElement>(
      '[data-testid="app-nav-rail-active-indicator"]',
    );
    if (!indicator) return null;
    const list = indicator.parentElement;
    const tile = list?.querySelector<HTMLElement>('[data-active="true"] > span');
    if (!tile) return null;
    const i = indicator.getBoundingClientRect();
    const t = tile.getBoundingClientRect();
    // Whole pixels; `|| 0` folds the -0 that rounding a gap under half a pixel above yields,
    // which `toBe(0)` would otherwise read as a different number.
    const px = (value: number) => Math.round(value) || 0;
    return {
      count: document.querySelectorAll('[data-testid="app-nav-rail-active-indicator"]').length,
      offsetY: px(i.top - t.top),
      offsetHeight: px(i.height - t.height),
      offsetX: px(i.left - t.left),
      offsetWidth: px(i.width - t.width),
    };
  });
}

async function readChrome(page: Page) {
  return page.evaluate(() => {
    const h1 = document.querySelector("h1");
    const cs = h1 ? getComputedStyle(h1) : null;
    return {
      h1Y: h1 ? Math.round(h1.getBoundingClientRect().top) : null,
      h1FocusVisible: h1 ? h1.matches(":focus-visible") : false,
      h1Focused: h1 ? document.activeElement === h1 : false,
      outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth}` : "",
      titled: [...document.querySelectorAll('[data-testid^="app-nav-rail-item-"]')]
        .filter((el) => el.getAttribute("title"))
        .map((el) => `${el.getAttribute("data-testid")} title="${el.getAttribute("title")}"`),
      railItems: document.querySelectorAll('[data-testid^="app-nav-rail-item-"]').length,
    };
  });
}

test.describe("rail destinations", () => {
  test("every rail destination keeps one indicator on its tile and the title in place, and raises no tooltip or focus ring", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page, "ko");
    await page.goto("/ko/topology/?guides=off", { waitUntil: "networkidle" });
    // The folder is read after the page loads, and the title arrives with it.
    await expect(page.locator("h1").first()).toBeAttached();

    const start = await readIndicator(page);
    expect(start, "indicator not found; a rotten selector voids this gate").not.toBeNull();
    expect(start!.count, "several indicators make the 'it moves' claim false").toBe(1);
    // The indicator settles onto its tile as the folder's screen arrives; the claim is where it rests.
    await expect
      .poll(() => readIndicator(page))
      .toMatchObject({ offsetY: 0, offsetHeight: 0, offsetX: 0, offsetWidth: 0 });

    const first = await readChrome(page);
    expect(first.railItems, "no rail destination found").toBeGreaterThan(3);
    expect(first.h1Y, "no h1 on first arrival").not.toBeNull();

    for (const destination of DESTINATIONS) {
      await page.getByTestId(`app-nav-rail-item-${destination.id}`).click();
      await page.waitForURL(destination.url);
      await waitForPageSettled(page);

      await expect
        .poll(async () => (await readIndicator(page))?.offsetY, { timeout: 5_000 })
        .toBe(0);
      const settled = await readIndicator(page);
      expect(settled!.count, `${destination.id}: indicator count grew`).toBe(1);
      expect(settled!.offsetHeight, `${destination.id}: height differs from tile`).toBe(0);
      expect(settled!.offsetX, `${destination.id}: shifted sideways`).toBe(0);
      expect(settled!.offsetWidth, `${destination.id}: width differs from tile`).toBe(0);

      const chrome = await readChrome(page);
      if (destination.id === "map") {
        expect(chrome.h1Y, "map: title moved after the round trip").toBe(first.h1Y);
      }
      expect(
        chrome.titled,
        `${destination.id}: a native tooltip stands beside the rail's own label`,
      ).toEqual([]);
      expect(chrome.h1FocusVisible, `${destination.id}: title shows a focus ring`).toBe(false);
      expect(chrome.outline, `${destination.id}: title keeps an outline`).toMatch(/none|0px/);
      if (destination.id === "changes") {
        expect(chrome.h1Focused, "route change did not move focus to the title").toBe(true);
      }
    }
  });

  test("a codebase folder's rail draws Work but no Automations tile, and Automations opens by address with no tile active", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    await page.goto("/en/topology/?guides=off");
    await expect(page.getByTestId("app-nav-rail-item-map")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("app-nav-rail-item-automations")).toHaveCount(0);
    await expect(page.getByTestId("app-nav-rail-item-workStatus")).toBeVisible();

    for (const route of ["/en/automations/"]) {
      await page.goto(`${route}?guides=off`);
      await expect(page.locator("[data-page-title]").first(), `${route}: the page did not open`).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("app-nav-rail-item-map"), `${route}: the rail is gone`).toBeVisible();
      await expect(page.locator('[data-testid^="app-nav-rail-item-"][data-active="true"]'), `${route}: a tile claims the page`).toHaveCount(0);
      await expect(page.locator('[data-testid^="app-nav-rail-item-"][aria-current="page"]'), `${route}: a tile claims the page`).toHaveCount(0);
    }
  });

  // A page of its own for each width: a dev server's many loads in one page end in a failed module fetch.
  for (const width of [1920, 1512, 1040]) {
    test(`every rail destination's title starts at 84 and at one y at ${width}`, async ({ page }) => {
      test.setTimeout(90_000);
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page, "ko");
      await page.setViewportSize({ width, height: 900 });
      const measured: { route: string; left: number; top: number }[] = [];
      for (const route of TITLE_ROUTES) {
        await page.goto(`${route}${route.includes("?") ? "&" : "?"}guides=off`);
        const title = page.locator("[data-page-title]").first();
        await expect(title, `${route}: no page title`).toBeVisible({ timeout: 15_000 });
        await waitForPageSettled(page);
        const rect = await title.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return { left: Math.round(box.left), top: Math.round(box.top) };
        });
        measured.push({ route, ...rect });
      }
      expect(measured.length, "a route went unmeasured").toBe(TITLE_ROUTES.length);
      const report = measured.map((m) => `${m.route} ${m.left},${m.top}`).join(" / ");
      expect([...new Set(measured.map((m) => m.left))], `the title x differs: ${report}`).toEqual([84]);
      expect(new Set(measured.map((m) => m.top)).size, `the title y differs: ${report}`).toBe(1);
    });
  }

  test.describe("on a Mac with Atlas Hand, whose rail is the fullest", () => {
    test.use({ userAgent: ON_A_MAC });
    for (const locale of ["en", "ko", "ja"]) for (const size of TEXT_SIZES) {
      test(`with names, every entry keeps its label in the smallest window, ${locale} at ${size} text`, async ({ page }) => {
        await page.setViewportSize(SMALLEST_WINDOW);
        await setTextSize(page, size);
        await page.addInitScript(() => window.localStorage.setItem("atlas.appearance.rail-names", "names"));
        await installDesktopRailRuntime(page);
        await mountDesktopVault(page, locale);
        await fakeOperations(page, { hand_is_offered: () => true });
        await page.goto(`/${locale}/agents/`);
        await expect(page.getByTestId("app-nav-rail-item-agents")).toHaveAttribute("data-active", "true");
        await expect(page.locator('[data-testid^="app-nav-rail-item-"]')).toHaveCount(12);
        const outOfSight = () => page.getByTestId("app-nav-rail").locator("nav").evaluate((nav) => {
          const pane = nav.getBoundingClientRect();
          return [...nav.querySelectorAll('[data-testid^="app-nav-rail-item-"]')].flatMap((entry) =>
            [...entry.children].filter((part) => {
              const box = part.getBoundingClientRect();
              return box.top < pane.top || box.bottom > pane.bottom;
            }).map(() => entry.textContent));
        });
        await expect.poll(outOfSight).toEqual([]);
        // The usage tile, which stands above Settings once an agent has reported, takes this much of the rail.
        await page.getByTestId("app-nav-rail-utility-tier").evaluate((tier) => {
          const usage = document.createElement("div");
          usage.style.cssText = "flex: none; width: 1px; height: var(--app-nav-rail-tile-height)";
          tier.prepend(usage);
        });
        await expect.poll(outOfSight, "beside the usage tile").toEqual([]);
        await expect.poll(async () => (await readIndicator(page))?.offsetY, "the mark stays on its tile").toBe(0);
        await page.screenshot({ path: test.info().outputPath("rail.png") });
      });
    }
  });
});
