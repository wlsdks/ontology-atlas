import { expect, type Locator, type Page } from "@playwright/test";

import { PAGE_RIGHT_ROOM_VAR } from "../../../src/shared/lib/overlays/right-dock-reserve";
import { SMALLEST_WINDOW } from "../page-fit";

/** The page of the smallest window with the agent's panel beside it, and of a 1280 window with it. */
export const NARROWEST_PAGE = 540;
const RAIL = 64;

/** The smallest window with a page this wide in it, as the panel beside it leaves one; no panel is needed. */
export async function narrowPageTo(page: Page, width: number, window: { width: number; height: number } = SMALLEST_WINDOW): Promise<void> {
  await page.setViewportSize(window);
  await page.evaluate(([name, room]) => document.documentElement.style.setProperty(name!, `${room}px`), [PAGE_RIGHT_ROOM_VAR, String(window.width - RAIL - width)]);
  await expect.poll(() => page.getByTestId("app-shell-body-slot").evaluate((pane) => pane.clientWidth)).toBe(width);
}

/** As if the panel was hidden again. */
export async function giveRoomBack(page: Page): Promise<void> {
  await page.evaluate((name) => document.documentElement.style.removeProperty(name), PAGE_RIGHT_ROOM_VAR);
}

/** Whole in the window, and nothing lies over it: a press would reach it. */
export async function expectPressable(control: Locator): Promise<void> {
  // Not 1: an edge on a part of a pixel counts as a little outside.
  await expect(control).toBeInViewport({ ratio: 0.99 });
  await control.click({ trial: true });
}

/** Text and controls past the page's own edge, where the panel would cover them. */
export async function pastThePage(page: Page): Promise<string[]> {
  return page.getByTestId("app-shell-body-slot").evaluate((pane) => {
    const edge = pane.getBoundingClientRect().right;
    return [...pane.querySelectorAll("button, a, h1, h2, h3, p, li, input, textarea, [role=tab], [role=option]")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 2 && box.height > 2 && box.right > edge + 1 && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !element.closest("[data-scroll-x]");
      })
      .map((element) => `${element.tagName} ${element.getAttribute("data-testid") ?? ""} ${element.textContent?.trim().slice(0, 40)}`);
  });
}

/** A Harness list that stands first on a narrow page: a press on its row opens it, its button goes back, and room brings both. */
export async function expectHarnessListFirst(page: Page, content: Locator, row: Locator, button: string): Promise<void> {
  const list = page.locator("[data-harness-pane=list]");
  const toggle = page.getByTestId("page-list-button");
  await expect(content).toBeVisible({ timeout: 30_000 });
  await expect(toggle).toBeHidden();
  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(list).toBeVisible();
  await expect(content).toBeHidden();
  await expect(toggle).toHaveText(button);
  expect(await pastThePage(page)).toEqual([]);
  await expectPressable(row);
  await row.click();
  await expect(content).toBeVisible();
  await expect(list).toBeHidden();
  expect(await pastThePage(page)).toEqual([]);
  await toggle.click();
  await expect(list).toBeVisible();
  await giveRoomBack(page);
  await expect(content).toBeVisible();
}
