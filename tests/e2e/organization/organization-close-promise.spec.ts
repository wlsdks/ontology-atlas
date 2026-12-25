import { expect, test } from "@playwright/test";

import { FIXTURE_OVERVIEW } from "./organization-bridge";
import { openToday } from "./organization-screen-harness";

/** The first risk of the fixture's day is a promise past due; the second another promise. */
const LATE = "Ledger access";
const NEXT = "Sample report";

test("a promise recorded as done leaves Today for the next risk, and Undo brings it back", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await openToday(page, FIXTURE_OVERVIEW);
  const lead = page.getByTestId("today-risk-lead");
  const form = page.getByTestId("close-promise-dialog");
  const save = page.getByTestId("close-promise-save");
  await expect(lead.getByRole("heading")).toHaveText(LATE);

  await page.getByTestId("today-risk-record").click();
  await expect(form.getByRole("heading", { level: 2 })).toContainText(LATE);
  await expect(save).toBeDisabled();
  await page.getByTestId("close-promise-done").click();
  await page.getByTestId("close-promise-basis-seen").click();
  await page.getByTestId("close-promise-sentence").fill("The ledger opened for me this morning.");
  await expect(save).toBeEnabled();
  await page.getByTestId("close-promise-sentence").press("Enter");

  await expect(form).toHaveCount(0);
  await expect(lead.getByRole("heading")).toHaveText(NEXT);
  await expect(lead.getByTestId("today-risk-row")).toBeFocused();

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(lead.getByRole("heading")).toHaveText(LATE);

  // The opened risk offers the same act, and closes with the promise it was about.
  await lead.getByTestId("today-risk-row").click();
  await page.getByTestId("today-risk-detail-record").click();
  await page.getByTestId("close-promise-dropped").click();
  await page.getByTestId("close-promise-basis-seen").click();
  await page.getByTestId("close-promise-sentence").fill("We agreed to use the monthly export instead.");
  await save.click();
  await expect(page.getByTestId("today-risk-detail")).toHaveCount(0);
  await expect(lead.getByRole("heading")).toHaveText(NEXT);
});

test("Open in Organization lands on what the risk rests on, and the promise's document records the outcome too", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openToday(page, FIXTURE_OVERVIEW);
  await page.getByTestId("today-risk-lead").getByTestId("today-risk-row").click();
  await page.getByTestId("today-risk-open-organization").click();
  const detail = page.getByTestId("organization-detail");
  const state = detail.locator('[data-relation="state"]');
  await expect(detail.getByTestId("organization-detail-title")).toHaveText(LATE);
  await expect(detail.locator("[data-marked]")).toHaveAttribute("data-relation", "due");
  await expect(detail.locator("[data-marked]")).toBeInViewport({ ratio: 1 });

  await expect(page.getByTestId("organization-record-outcome")).toBeInViewport({ ratio: 1 });
  await page.getByTestId("organization-record-outcome").click();
  await page.getByTestId("close-promise-done").click();
  await page.getByTestId("close-promise-basis-seen").click();
  await page.getByTestId("close-promise-sentence").fill("The ledger opened for me this morning.");
  await page.getByTestId("close-promise-save").click();
  await expect(page.getByTestId("organization-record-outcome")).toHaveCount(0);
  await expect(state).toContainText("Done");
  await expect(state).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByTestId("organization-record-outcome")).toBeVisible();
});

test("a document opened by its address keeps the place it was left at later in the visit", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openToday(page, FIXTURE_OVERVIEW);
  await page.getByTestId("today-risk-lead").getByTestId("today-risk-row").click();
  await page.getByTestId("today-risk-open-organization").click();
  const title = page.getByTestId("organization-detail-title");
  const scroller = page.getByTestId("organization-detail").locator("xpath=..");
  const top = () => scroller.evaluate((node) => Math.round(node.scrollTop));
  await expect(page.getByTestId("organization-compare")).toBeInViewport();
  await scroller.evaluate((node) => { node.scrollTop = 40; });
  await expect.poll(top).toBe(40);
  await page.getByTestId("organization").getByRole("option").filter({ hasText: "Claims team" }).first().click();
  await expect(title).toHaveText("Claims team");
  await page.getByTestId("organization-figure-pastDue").click();
  await expect(title).toHaveText(LATE);
  await expect.poll(top).toBe(40);
});
