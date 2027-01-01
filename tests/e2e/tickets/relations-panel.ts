import { expect, type Page } from "@playwright/test";

/** The picture of Relations and the panel beside it, as a person reaches them. */

export const inTime = (page: Page, number: string) => page.locator(`[data-in-time="${number}"]`);
export const panel = (page: Page) => page.getByTestId("tickets-relations-panel");
export const listsPress = (page: Page) => page.getByTestId("tickets-for-person");
export const back = (page: Page) => page.getByTestId("tickets-relations-back");
/** The name of what is open in the lists. */
export const heading = (page: Page) => panel(page).getByRole("heading", { level: 2 });
export const groupRow = (page: Page, about: string) => page.getByTestId("tickets-left-again-groups").getByRole("button", { name: about });
export const line = (page: Page, number: number) => page.getByTestId("tickets-relations-lines").getByRole("button", { name: `${number}. ` });

/** The lists, also from a line or a label that is open in them. */
export async function openLists(page: Page) {
  await expect(listsPress(page)).toBeVisible();
  if (await back(page).isVisible()) await back(page).click();
  else if ((await listsPress(page).getAttribute("aria-expanded")) !== "true") await listsPress(page).click();
  await expect(listsPress(page)).toHaveAttribute("aria-expanded", "true");
}

export async function openLine(page: Page, number: number) {
  await openLists(page);
  await line(page, number).click();
  await expect(heading(page)).toBeFocused();
}

export async function leaveAndReturn(page: Page) {
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("tickets")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await expect(page.getByTestId("tickets-relations")).toBeVisible();
}
