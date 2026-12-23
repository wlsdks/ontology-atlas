import { expect, test, type Page } from "@playwright/test";

import { TEXT_SIZE_ROOT_PERCENT } from "../../../../src/shared/lib/preferences/text-size";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { answerWorkarounds, serveFakeWorkarounds } from "../../fake-workarounds-commands";
import { SMALLEST_WINDOW } from "../../page-fit";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForAnimationsDone, waitForBoxStill, waitFrames } from "../../settle";

/**
 * The map's toolbar keeps one row at every width the app allows: what you already visited gives way
 * first, no piece leaves the window or passes under another, and Chat stands where it stood before
 * the first visit (`use-toolbar-fold.ts`).
 */

const WIDTHS = [1440, 1280, 1040] as const;
const TEXT_SIZES = ["default", "larger"] as const;

const REPORT = {
  status: "ready", total: 49, filesCounted: 412, unreadable: 0, offMapTotal: 0, places: [], historyStart: null, head: "c11",
  weeks: Array.from({ length: 12 }, (_, index) => ({ weekStart: `2026-${String(10 + Math.floor(index / 5)).padStart(2, "0")}-${String(5 + (index % 5) * 5).padStart(2, "0")}`, commit: `c${index}`, total: 40, byPlace: {} })),
} as unknown as Parameters<typeof answerWorkarounds>[1];

async function openMap(page: Page, locale: string, textSize: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true, writable: true });
  await page.addInitScript((size) => window.localStorage.setItem("atlas.appearance.text-size", size), textSize);
  await serveFakeWorkarounds(page);
  await openMapOnApp(page, `/${locale}/topology/?guides=off&e2e=1`);
  await expect.poll(() => page.evaluate(() => window.__atlasMap?.nodes().length ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  await answerWorkarounds(page, REPORT);
  await expect(page.getByTestId("workarounds-chip")).toHaveAttribute("data-state", "ready");
}

/** Every piece on screen, left to right, with the row they stand in; Chat is no piece while a panel covers it. */
function readToolbar(page: Page) {
  return page.evaluate(() => {
    const toolbar = document.querySelector<HTMLElement>('[data-testid="topology-top-toolbar"]')!;
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
    };
    const pieces = [
      ...toolbar.querySelectorAll('[data-testid="map-command-bar"], [data-testid="workarounds-chip"], [data-testid="topology-trail-chip-trigger"], [data-testid="topology-utility-action-lane"]'),
    ].filter((el) => !el.matches("[inert]")).map((el) => ({ id: el.getAttribute("data-testid")!, ...box(el) })).filter((piece) => piece.width > 0);
    const segments = [...toolbar.querySelectorAll('[data-testid="map-command-bar"] [data-chrome-segment]')].map(box);
    return { fold: Number(toolbar.dataset.toolbarFold), folded: toolbar.dataset.toolbarFolded ?? "", toolbar: box(toolbar), pieces, segments };
  });
}

async function expectOneRow(page: Page, where: string) {
  const read = await readToolbar(page);
  const bar = read.pieces[0]!;
  for (const [index, piece] of read.pieces.entries()) {
    expect(piece.right, `${piece.id} ends inside the toolbar, ${where}`).toBeLessThanOrEqual(read.toolbar.right + 0.5);
    expect(Math.abs(piece.top - bar.top), `${piece.id} stands in the one row, ${where}`).toBeLessThanOrEqual(1);
    if (index > 0) expect(piece.left, `${piece.id} clears ${read.pieces[index - 1]!.id}, ${where}`).toBeGreaterThanOrEqual(read.pieces[index - 1]!.right + 4);
  }
  for (const segment of read.segments) expect(segment.right, `a segment stays inside the bar, ${where}`).toBeLessThanOrEqual(bar.right + 0.5);
  return read;
}

/** The fold is measured in the frames after a resize; its last piece then holds its place. */
async function toolbarStill(page: Page) {
  await waitFrames(page, 4);
  await waitForBoxStill(page.getByTestId("topology-utility-action-lane"));
  await waitForBoxStill(page.getByTestId("map-legend"));
}

const chatOf = (read: Awaited<ReturnType<typeof readToolbar>>) => read.pieces.find((piece) => piece.id === "topology-utility-action-lane")!;

for (const locale of ["en", "ko"]) {
  for (const textSize of TEXT_SIZES) {
    test(`the toolbar keeps one row and Chat its place, ${locale} at ${TEXT_SIZE_ROOT_PERCENT[textSize]}% text`, async ({ page }) => {
      test.setTimeout(90_000);
      await openMap(page, locale, textSize);
      const before = new Map<number, Awaited<ReturnType<typeof readToolbar>>>();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 720 });
        await toolbarStill(page);
        before.set(width, await expectOneRow(page, `no visit at ${width}`));
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByTestId("topology-index-row").nth(1).click();
      await expect(page.getByTestId("topology-trail-chip-trigger")).toBeAttached();
      for (const width of [1440, 1280]) {
        await page.setViewportSize({ width, height: 720 });
        await toolbarStill(page);
        await expectOneRow(page, `panel open at ${width}`);
      }
      await page.keyboard.press("Escape");
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 720 });
        await toolbarStill(page);
        const after = await expectOneRow(page, `one visit at ${width}`);
        const was = before.get(width)!;
        expect([chatOf(after).left, chatOf(after).top], `Chat did not move at ${width}`).toEqual([chatOf(was).left, chatOf(was).top]);
        const others = (read: typeof was) => [...read.segments, ...read.pieces.filter((piece) => piece.id !== "topology-trail-chip-trigger")].map(({ left, right }) => [left, right]);
        if (was.fold > 0) expect(others(after), `no other piece changed form at ${width}`).toEqual(others(was));
      }
    });
  }
}

test("the View menu holds a folded chip's row and no other, fits the smallest window, and its history row opens the chip's list", async ({ page }) => {
  await openMap(page, "en", "larger");
  await page.getByTestId("topology-index-row").nth(1).click();
  await expect(page.getByTestId("topology-trail-chip-trigger")).toBeAttached();
  await page.keyboard.press("Escape");
  const menu = page.getByTestId("topology-view-3d-menu");
  const folded = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 720 });
    await toolbarStill(page);
    await page.getByTestId("topology-view-3d").click();
    await expect(menu).toBeVisible();
    const names = (await readToolbar(page)).folded.split(" ");
    folded.push(names.includes("history-chip"));
    await expect(page.getByTestId("topology-view-menu-history"), `History at ${width}`).toBeVisible({ visible: names.includes("history-chip") });
    await expect(page.getByTestId("topology-view-menu-workarounds"), `workarounds at ${width}`).toBeVisible({ visible: names.includes("workaround-chip") });
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
  expect(folded, "both cases were seen").toEqual([false, expect.any(Boolean), true]);
  await page.getByTestId("topology-view-3d").click();
  await expect(menu).toBeVisible();
  expect((await menu.boundingBox())!.y + (await menu.boundingBox())!.height).toBeLessThanOrEqual(720);
  const last = page.getByTestId("map-open-documents");
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.getByTestId("topology-view-menu-history").click();
  const list = page.getByTestId("topology-trail-chip-popover");
  await expect(list).toBeVisible();
  const segment = (await page.getByTestId("topology-view-3d").boundingBox())!;
  expect(Math.abs((await list.boundingBox())!.x - segment.x)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("topology-view-3d")).toBeFocused();
});

/** The menu's box against the panel's, once both have settled. */
async function expectMenuInsidePanel(page: Page, trigger: string, where: string) {
  await page.getByTestId(trigger).click();
  const menu = page.getByTestId("map-detail-panel").locator('[role="menu"]');
  await expect(menu).toBeVisible();
  await waitForAnimationsDone(menu);
  const [inner, outer] = [(await menu.boundingBox())!, (await page.getByTestId("map-detail-panel").boundingBox())!];
  expect(inner.x, `the menu starts inside the panel, ${where}`).toBeGreaterThanOrEqual(outer.x);
  expect(inner.x + inner.width, `the menu ends inside the panel, ${where}`).toBeLessThanOrEqual(outer.x + outer.width);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
}

for (const locale of ["en", "ko"]) {
  for (const textSize of TEXT_SIZES) {
    test(`beside a panel in the smallest window the folder, search, view and legend stay clear of it, ${locale} at ${TEXT_SIZE_ROOT_PERCENT[textSize]}% text`, async ({ page }) => {
      test.setTimeout(90_000);
      await openMap(page, locale, textSize);
      await page.setViewportSize(SMALLEST_WINDOW);
      const expectClearOf = async (panelId: string, where: string) => {
        const panel = page.getByTestId(panelId);
        await expect(panel).toBeVisible();
        await waitForBoxStill(panel);
        await toolbarStill(page);
        const read = await expectOneRow(page, where);
        // Folder, search and View: three segments, each its own press.
        expect(read.segments.length, `every command stands, ${where}`).toBeGreaterThanOrEqual(3);
        const edge = (await panel.boundingBox())!.x;
        const legend = (await page.getByTestId("map-legend").boundingBox())!;
        expect(legend.x + legend.width, `the legend ends before the panel, ${where}`).toBeLessThanOrEqual(edge);
        const list = page.getByTestId("topology-index-panel");
        if (await list.isVisible()) {
          const box = (await list.boundingBox())!;
          expect(box.y + box.height, `the concept list ends above the legend, ${where}`).toBeLessThanOrEqual(legend.y);
        }
        for (const [index, segment] of read.segments.entries()) {
          expect(segment.width, `segment ${index} is wide enough to press, ${where}`).toBeGreaterThanOrEqual(24);
          expect(segment.right, `segment ${index} ends before the panel, ${where}`).toBeLessThanOrEqual(edge);
          if (index > 0) expect(segment.left, `segment ${index} clears the one before it, ${where}`).toBeGreaterThanOrEqual(read.segments[index - 1]!.right - 0.5);
        }
      };
      await page.getByTestId("topology-index-row").nth(1).click();
      await expectClearOf("map-detail-panel", "a concept chosen");
      await expectMenuInsidePanel(page, "map-detail-panel-edit-menu-trigger", "Edit");
      await expectMenuInsidePanel(page, "map-detail-panel-more-menu-trigger", "More");
      await page.getByTestId("topology-index-tab").click();
      await expectClearOf("map-detail-panel", "a concept chosen and the list opened again");
      await page.getByTestId("map-detail-panel-close").click();
      await page.getByTestId("ontology-map-canvas").focus();
      await page.keyboard.press("n");
      await expectClearOf("create-node-form", "the create card open");
    });
  }
}
