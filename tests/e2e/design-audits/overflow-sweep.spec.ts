import { waitForDocumentPaint } from '../visual-ready';
import { test, expect } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Widths follow the stylesheets: one window at the narrowest width of every band their width media
 * queries cut, from the app's 1040x720 floor (`src-tauri/tauri.conf.json`) up. Overflow appears at a
 * band's narrow edge, and two widths in one band render the same rules, so a width between two
 * queries measures nothing a band's floor did not.
 */
const APP_FLOOR = { width: 1040, height: 720 };

/** The window widths at which a loaded stylesheet's width media query starts to hold, sorted. */
async function mediaBandFloors(page: import("@playwright/test").Page): Promise<number[]> {
  return page.evaluate((floor) => {
    const starts = new Set<number>();
    const px = (value: string, unit: string) => Number(value) * (unit === "rem" ? 16 : 1);
    const visit = (rules: CSSRuleList) => {
      for (const rule of [...rules]) {
        if (rule instanceof CSSMediaRule) {
          const text = rule.conditionText;
          for (const [, value, unit] of text.matchAll(/(?:min-width:\s*|width\s*>=\s*)([\d.]+)(px|rem)/g)) starts.add(Math.ceil(px(value!, unit!)));
          for (const [, value, unit] of text.matchAll(/max-width:\s*([\d.]+)(px|rem)/g)) starts.add(Math.floor(px(value!, unit!)) + 1);
          for (const [, value, unit] of text.matchAll(/width\s*<\s*([\d.]+)(px|rem)/g)) starts.add(Math.ceil(px(value!, unit!)));
        }
        if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of [...document.styleSheets]) {
      try {
        visit(sheet.cssRules);
      } catch {
        // A sheet from another origin keeps its rules to itself; the app serves none.
      }
    }
    return [floor, ...[...starts].filter((width) => width > floor)].sort((x, y) => x - y);
  }, APP_FLOOR.width);
}

const ONTOLOGY_LIBRARY_ROUTE = "/en/library/?tab=ontology&guides=off";

const ROUTES = [
  "/en/",
  "/en/projects/",
  "/en/project/fallback/?slug=ontology-atlas",
  "/en/project/new/",
  // Only the user-facing surfaces still alive after R10 (auth and cloud surfaces permanently removed).
  "/en/topology/",
  "/en/ontology/",
  "/en/architecture/?view=overview&guides=off",
  ONTOLOGY_LIBRARY_ROUTE,
  "/en/download/",
];

async function waitForOverflowSurface(
  page: import("@playwright/test").Page,
  url: string,
) {
  if (url !== ONTOLOGY_LIBRARY_ROUTE) return;
  await expect(page).toHaveURL(
    (current) =>
      current.pathname === "/en/library/" &&
      current.searchParams.get("tab") === "ontology",
  );
  await expect(
    page.locator('#library-workspace-tabpanel-ontology [data-docs-viewer]'),
  ).toBeVisible();
}

async function measureOverflow(page: import("@playwright/test").Page) {
  return page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    bodyScroll: document.body.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
}

/** Named so the probe calls the same predicate as the gate; deleting a term then turns the probe red. */
function isOverflowing({
  scroll,
  bodyScroll,
  client,
}: {
  scroll: number;
  bodyScroll: number;
  client: number;
}) {
  return scroll > client || bodyScroll > client;
}

test("no route overflows sideways at the narrowest width of any band the stylesheets declare", async ({ page }) => {
  // A hang detector: about two seconds a route at each width.
  test.setTimeout(600_000);
  await installDesktopRailRuntime(page);
  await page.setViewportSize(APP_FLOOR);
  await mountDesktopVault(page);
  const widths = await mediaBandFloors(page);
  console.log(`[OVF] widths: ${widths.join(", ")}`);
  expect(widths.length, "the stylesheets declare width bands; none read means the reader broke").toBeGreaterThan(3);
  for (const width of widths) {
    await test.step(`${width} wide`, async () => {
      await page.setViewportSize({ width, height: Math.max(APP_FLOOR.height, Math.round((width * 9) / 16)) });
      const violations: Array<{ route: string; scroll: number; bodyScroll: number; client: number }> = [];
      for (const url of ROUTES) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await waitForDocumentPaint(page);
        await waitForOverflowSurface(page, url);
        const measured = await measureOverflow(page);
        if (isOverflowing(measured)) violations.push({ route: url, ...measured });
      }
      expect.soft(violations, `overflow at ${width} wide: ${JSON.stringify(violations)}`).toHaveLength(0);
    });
  }
});

/**
 * Instrument probe: `html` and `body` set `overflow-x: hidden`, so `documentElement.scrollWidth`
 * does not grow and only `body.scrollWidth` reports overflow. Deleting the `bodyScroll` term
 * as redundant turns this red.
 */
test("instrument probe: catches an overflowing element for real, which documentElement alone cannot", async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.setViewportSize({ width: 1040, height: 720 });
  await mountDesktopVault(page, "ko");
  await page.goto("/ko/library/?tab=ontology&guides=off", { waitUntil: "domcontentloaded" });
  await waitForDocumentPaint(page);
  await expect(
    page.locator('#library-workspace-tabpanel-ontology [data-docs-viewer]'),
  ).toBeVisible();

  const clean = await measureOverflow(page);
  expect(
    isOverflowing(clean),
    "if it overflows before planting, this probe proves nothing",
  ).toBe(false);

  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div data-testid="ovf-probe" style="width:1400px;height:8px"></div>',
    );
  });
  await waitForDocumentPaint(page);
  const dirty = await measureOverflow(page);

  /* **Calls the gate's own predicate** — asserting the measurement alone stays green when a term is deleted. */
  expect(
    isOverflowing(dirty),
    "the gate's verdict formula missed the planted 1400px, so this sweep's zero is not evidence",
  ).toBe(true);
  expect(
    dirty.scroll,
    "if documentElement.scrollWidth saw the overflow, the overflow-x:hidden premise changed; update this message then",
  ).toBeLessThanOrEqual(dirty.client);

  await page.evaluate(() => document.querySelector('[data-testid="ovf-probe"]')?.remove());
});

// Resize transition 1920<->2560: changes the viewport without a reload to check that no overflow
// appears at the moment `.topology-ui-scale`'s zoom media query recomputes. This is closest to
// resizing after an SPA route change (plugging or unplugging an external monitor, dragging the
// window). One opened folder serves every route.
test("no route overflows while the window crosses the 2400 zoom query and back", async ({ page }) => {
  test.setTimeout(600_000);
  await installDesktopRailRuntime(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mountDesktopVault(page);
  for (const url of ROUTES) {
    await test.step(url, async () => {
      const violations: Array<{ step: string; scroll: number; client: number }> = [];
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await waitForDocumentPaint(page);
      await waitForOverflowSurface(page, url);

      await page.setViewportSize({ width: 2560, height: 1440 });
      await waitForDocumentPaint(page);
      const afterGrow = await measureOverflow(page);
      if (afterGrow.scroll > afterGrow.client) violations.push({ step: "1920->2560", ...afterGrow });

      await page.setViewportSize({ width: 1920, height: 1080 });
      await waitForDocumentPaint(page);
      const afterShrink = await measureOverflow(page);
      if (afterShrink.scroll > afterShrink.client) violations.push({ step: "2560->1920", ...afterShrink });

      expect.soft(violations, `resize-transition overflow on ${url}: ${JSON.stringify(violations)}`).toHaveLength(0);
    });
  }
});
