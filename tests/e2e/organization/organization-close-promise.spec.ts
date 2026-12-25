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
