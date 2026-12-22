import { expect, test } from "@playwright/test";

import { setTextSize, SMALLEST_WINDOW } from "../page-fit";
import { FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization, showList } from "./organization-screen-harness";

test("a folder of 3,000 documents keeps fewer than 200 options in the page", async ({ page }) => {
  const documents = Array.from({ length: 3000 }, (_, index) => ({
    slug: `organization/roles/seat-${index}`, type: "role", title: `Seat ${index}`, summary: "A seat.",
    relations: [], openQuestions: [], hasReading: false,
  }));
  await openOrganization(page, { ...FIXTURE_OVERVIEW, documents, accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [] });
  await showList(page);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "everything");
  await expect(page.getByTestId("organization-row").first()).toBeVisible();
  expect(await page.getByRole("option").count()).toBeLessThan(200);
  await page.getByTestId("organization-list").focus();
  await page.keyboard.press("End");
  await expect(page.getByTestId("organization-detail-title")).toHaveText("Seat 2999");
  expect(await page.getByRole("option").count()).toBeLessThan(200);
});

test("larger text grows the three sources' drawing whole: names under their tiles, lines meeting them", async ({ page }) => {
  await page.setViewportSize(SMALLEST_WINDOW);
  await setTextSize(page, "larger");
  await openOrganization(page, FIXTURE_OVERVIEW);
  await showList(page);
  const measured = await page.getByTestId("organization-drawing").evaluate((figure) => ["written", "said", "seen"].map((basis) => {
    const mark = figure.querySelector(`[data-testid="organization-mark-${basis}"]`)!;
    const [tile, name] = [...mark.children].map((child) => child.getBoundingClientRect());
    const count = figure.querySelector('[data-testid="organization-gap-written-said"]')!.getBoundingClientRect();
    return { basis, nameBelowTile: name!.top - tile!.bottom, countOffTileMiddle: Math.abs((count.top + count.bottom) / 2 - (tile!.top + tile!.bottom) / 2) };
  }));
  for (const mark of measured) {
    expect(mark.nameBelowTile, `${mark.basis}: its name lies on its tile`).toBeGreaterThanOrEqual(0);
    expect(mark.countOffTileMiddle, `${mark.basis}: the line's count stands off the tile's middle`).toBeLessThanOrEqual(1);
  }
});
