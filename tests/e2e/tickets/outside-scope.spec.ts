import { expect, test, type Page } from "@playwright/test";

import { openTickets } from "./open-tickets";
import { outsideAnswers, type OutsideName } from "./outside-answers";
import { back, heading, leaveAndReturn, line, listsPress, openLine, openLists, panel } from "./relations-panel";

/** Where merged work often left its scope: what is opened, by what, and where Back and a visit elsewhere lead. */

const LINE = "capabilities/cart>capabilities/stock-reservation";
const openAt = (page: Page, search: string, answer: OutsideName = "lines", width?: number) => openTickets(page, search, (planted) => { planted.outside = outsideAnswers(Date.now())[answer]; }, width);
const search = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

test("a line is walked to and opened in the lists, and Escape leads back a level at a time", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await openLists(page);
  await line(page, 1).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(line(page, 3)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
  await expect(heading(page)).toBeFocused();
  expect(search(page)).toEqual({ tab: "relations", line: LINE });
  await page.keyboard.press("Escape");
  await expect(line(page, 3)).toBeFocused();
  expect(search(page)).toEqual({ tab: "relations" });
  await page.keyboard.press("Space");
  await back(page).click();
  await expect(line(page, 3)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(listsPress(page)).toBeFocused();
});

test("a weaker line is in sight when the way leads back from it", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await openLists(page);
  await page.getByRole("button", { name: "12 more, less often" }).click();
  const weaker = page.getByTestId("tickets-relations-weaker").getByRole("button").first();
  await weaker.click();
  await expect(heading(page)).toHaveText(/^6 of the 10 tickets/);
  await back(page).click();
  await expect(weaker).toBeFocused();
});

test("a ticket of a line opens in List, and Back leads to the line, twice", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await openLine(page, 3);
  const behind = page.getByTestId("tickets-of-line").getByRole("button", { name: /^T-/ });
  await expect(behind).toHaveCount(49);
  for (let round = 0; round < 2; round += 1) {
    await panel(page).getByRole("button", { name: "T-720" }).first().click();
    await expect(page.getByTestId("tickets-relations")).toHaveCount(0);
    expect(search(page)).toEqual({ ticket: "T-720" });
    await page.goBack();
    await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
    await expect(heading(page)).toBeFocused();
  }
});

test("what was open is open after a visit elsewhere, and a line that is gone leads to those there are", async ({ page }) => {
  const { planted, changed } = await openAt(page, "?tab=relations");
  await openLine(page, 3);
  await leaveAndReturn(page);
  await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
  await back(page).click();
  await leaveAndReturn(page);
  await expect(line(page, 3), "the lists alone").toBeVisible();
  await listsPress(page).click();
  await leaveAndReturn(page);
  await expect(listsPress(page)).toHaveAttribute("aria-expanded", "false");

  await openLine(page, 3);
  if (planted.outside.kind !== "told" || planted.outside.standing.kind !== "lines") throw new Error("lines are planted");
  planted.outside.standing.lines.splice(2, 1);
  changed();
  await expect(page.getByTestId("tickets-relations-lines").getByRole("button")).toHaveCount(4);
  await expect(heading(page)).toHaveCount(0);
});

test("a first reading ends in lines while the lists are open", async ({ page }) => {
  const { planted } = await openAt(page, "?tab=relations", "reading");
  await openLists(page);
  await expect(page.getByTestId("tickets-left-again-groups")).toBeVisible();
  await expect(page.getByTestId("tickets-relations-lines")).toHaveCount(0);
  planted.outside = outsideAnswers(Date.now()).lines;
  await expect(line(page, 5)).toBeVisible();
});

test("nothing in the panel is wider than its place", async ({ page }) => {
  await openAt(page, "?tab=relations", "lines", 1728);
  for (const width of [1728, 1040, 820]) {
    await page.setViewportSize({ width, height: 900 });
    for (const open of [() => openLists(page), () => line(page, 3).click()]) {
      await open();
      const isWide = await panel(page).evaluate((opened) => [...opened.querySelectorAll("*")].some((each) => getComputedStyle(each).overflowY === "auto" && each.scrollWidth > each.clientWidth));
      expect(isWide, `at ${width}`).toBe(false);
    }
    await back(page).click();
    await expect(back(page)).toHaveCount(0);
  }
});
