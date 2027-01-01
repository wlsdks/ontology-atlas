import { expect, test, type Page } from "@playwright/test";

import { waitForBoxStill, waitFrames } from "../settle";
import { FIXTURE_OVERVIEW } from "./organization-bridge";
import { openToday, openWithAgent } from "./organization-screen-harness";

/** A notice stands beside what a person reads on these screens, as it does beside their buttons (`toast-clearance.ts`). */

const NOTICE = '[data-sonner-toast][data-front="true"]';

/** The words of `within` the notice lies over. */
async function wordsUnderNotice(page: Page, within: string): Promise<string[]> {
  await waitFrames(page, 4);
  await waitForBoxStill(page.locator(NOTICE));
  return page.evaluate(([notice, place]) => {
    const box = document.querySelector(notice)!.getBoundingClientRect();
    const words = document.createTreeWalker(document.querySelector(place)!, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const covered: string[] = [];
    while (words.nextNode()) {
      if (words.currentNode.parentElement!.closest('[aria-hidden="true"]')) continue;
      range.selectNodeContents(words.currentNode);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      if (right > box.left && left < box.right && bottom > box.top && top < box.bottom) covered.push(words.currentNode.textContent!);
    }
    return covered;
  }, [NOTICE, within] as const);
}

test("a notice on Today covers no words, and none of the map's key while its lines are lit", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openToday(page, FIXTURE_OVERVIEW);
  await page.getByTestId("today-field").fill("Refunds above 500 go to finance.");
  // This folder takes no write, so the notice says so and stays ten seconds.
  await page.getByTestId("today-field").press("Enter");
  await expect(page.locator(NOTICE)).toBeVisible();
  expect(await wordsUnderNotice(page, '[data-testid="today"]')).toEqual([]);

  await page.getByRole("link", { name: "Map", exact: true }).click();
  await page.getByTestId("organization-map-document").first().press("Enter");
  await expect(page.getByTestId("organization-map-key")).toHaveAttribute("data-lit", "true");
  await expect(page.getByTestId("organization-map-key-bases")).toHaveCSS("opacity", "1");
  expect(await wordsUnderNotice(page, '[data-testid="organization-map-key"]')).toEqual([]);
});

test("a ruling's notice leaves the foot of Organization and its press free in the smallest window", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: ["sources/a.md", "sources/b.md", "sources/c.md"] });
  await page.getByTestId("organization-compare").getByRole("button", { name: /This is right/ }).first().click();
  await expect(page.locator(NOTICE)).toBeVisible();
  expect(await wordsUnderNotice(page, '[data-testid="organization-foot"]')).toEqual([]);
});
