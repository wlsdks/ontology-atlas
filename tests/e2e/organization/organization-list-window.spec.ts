import { expect, test } from "@playwright/test";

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
