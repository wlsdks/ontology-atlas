import { expect, test, type Page } from "@playwright/test";

import { TEXT_SIZE_ROOT_PERCENT } from "../../../../src/shared/lib/preferences/text-size";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { answerWorkarounds, serveFakeWorkarounds } from "../../fake-workarounds-commands";
import { openMapOnApp } from "../open-map-on-app";
import { waitForBoxStill, waitFrames } from "../../settle";
import { storefrontSampleFiles } from "../storefront-sample-files";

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
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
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

/** Narrows or widens the window and waits until the toolbar has folded for it. */
async function standAtWidth(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 720 });
  await waitFrames(page);
  await waitForBoxStill(page.getByTestId("map-command-bar"));
}

const chatOf = (read: Awaited<ReturnType<typeof readToolbar>>) => read.pieces.find((piece) => piece.id === "topology-utility-action-lane")!;

for (const locale of ["en", "ko"]) {
  for (const textSize of TEXT_SIZES) {
    test(`the toolbar keeps one row and Chat its place, ${locale} at ${TEXT_SIZE_ROOT_PERCENT[textSize]}% text`, async ({ page }) => {
      test.setTimeout(90_000);
      await openMap(page, locale, textSize);
      const before = new Map<number, Awaited<ReturnType<typeof readToolbar>>>();
      for (const width of WIDTHS) {
        await standAtWidth(page, width);
        before.set(width, await expectOneRow(page, `no visit at ${width}`));
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByTestId("topology-index-row").nth(1).click();
      await expect(page.getByTestId("topology-trail-chip-trigger")).toBeAttached();
      for (const width of [1440, 1280]) {
        await standAtWidth(page, width);
        await expectOneRow(page, `panel open at ${width}`);
      }
      await page.keyboard.press("Escape");
      for (const width of WIDTHS) {
        await standAtWidth(page, width);
        const after = await expectOneRow(page, `one visit at ${width}`);
        const was = before.get(width)!;
        expect([chatOf(after).left, chatOf(after).top], `Chat did not move at ${width}`).toEqual([chatOf(was).left, chatOf(was).top]);
        const others = (read: typeof was) => [...read.segments, ...read.pieces.filter((piece) => piece.id !== "topology-trail-chip-trigger")].map(({ left, right }) => [left, right]);
        if (was.fold > 0) expect(others(after), `no other piece changed form at ${width}`).toEqual(others(was));
      }
    });
  }
}

test("the View menu fits the smallest window, and its history row opens the list the chip opens", async ({ page }) => {
  await openMap(page, "en", "larger");
  await page.getByTestId("topology-index-row").nth(1).click();
  await expect(page.getByTestId("topology-trail-chip-trigger")).toBeAttached();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1040, height: 720 });
  await page.getByTestId("topology-view-3d").click();
  const menu = page.getByTestId("topology-view-3d-menu");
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
