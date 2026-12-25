import { expect, test } from "@playwright/test";

import { FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization, showList } from "./organization-screen-harness";

test("a folder of 3,000 documents keeps fewer than 200 options in the page", async ({ page }) => {
  const documents = Array.from({ length: 3000 }, (_, index) => ({
    slug: `organization/roles/seat-${index}`, type: "role", title: `Seat ${index}`, summary: "A seat.",
    relations: [], openQuestions: [], hasReading: false,
  }));
  await openOrganization(page, { ...FIXTURE_OVERVIEW, documents, accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], workBands: [], unattached: [] });
  await showList(page);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "everything");
  await expect(page.getByTestId("organization-row").first()).toBeVisible();
  expect(await page.getByRole("option").count()).toBeLessThan(200);
  await page.getByTestId("organization-list").focus();
  await page.keyboard.press("End");
  await expect(page.getByTestId("organization-detail-title")).toHaveText("Seat 2999");
  expect(await page.getByRole("option").count()).toBeLessThan(200);
});

test("a folder of 3,000 works keeps fewer than 60 bands in the page, opens one, and comes back to its place", async ({ page }) => {
  const documents = Array.from({ length: 3000 }, (_, index) => ({
    slug: `organization/work/job-${index}`, type: "work", title: `Job ${index}`, summary: "",
    relations: [], openQuestions: [{ text: `Who checks job ${index}?`, ask: null }], hasReading: false,
  }));
  const workBands = documents.map(({ slug }) => ({ work: slug, holds: [{ slug, alsoIn: [] }], jobs: [] }));
  await openOrganization(page, { ...FIXTURE_OVERVIEW, documents, accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], workBands, unattached: [] });
  const bands = page.getByTestId("organization-band");
  await expect(bands.first()).toHaveAttribute("data-open", "true");
  await expect(bands.nth(1)).toHaveAttribute("data-open", "false");
  expect(await bands.count()).toBeLessThan(60);

  const scroller = bands.first().locator("xpath=../..");
  await scroller.evaluate((node) => { node.scrollTop = 60_000; });
  const far = page.locator('[data-testid="organization-band"][data-open="false"]').nth(8);
  await expect(far).toBeInViewport();
  const slug = (await far.getAttribute("data-slug"))!;
  const line = page.locator(`[data-band-toggle="${slug}"]`);
  await line.click();
  // The name takes the line's place, and the focus with it.
  await expect(line).toHaveAttribute("aria-expanded", "true");
  await expect(line).toBeFocused();
  expect(await bands.count()).toBeLessThan(60);

  const top = (await line.boundingBox())!.y;
  await page.getByTestId("app-nav-rail-item-flow").click();
  await expect(page.getByTestId("organization")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect(line).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => Math.abs((await line.boundingBox())!.y - top)).toBeLessThan(2);
});
