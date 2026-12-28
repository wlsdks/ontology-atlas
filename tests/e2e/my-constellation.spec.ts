import { expect, test, type Page } from "@playwright/test";

import type { WorkYear } from "../../src/shared/contract/agent-harness";
import type { AnswerOf } from "../helpers/fake-operations";
import { installDesktopRailRuntime, mountDesktopVault } from "./desktop-rail-arrival-harness";
import { fakeOperations } from "./fake-operations";
import { WORK_YEARS } from "./work-year-fixture";

/** Opens the screen from its tile, with the year read `answer` gives; returns how often it was asked. */
async function openMyConstellation(page: Page, answer: () => AnswerOf<"agent_work_year"> | Promise<WorkYear>): Promise<() => number> {
  let asked = 0;
  await installDesktopRailRuntime(page);
  await fakeOperations(page, { agent_work_year: () => ((asked += 1), answer()) });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-myConstellation").click();
  await expect(page.getByTestId("my-constellation-page")).toBeVisible();
  return () => asked;
}

const shownDay = (page: Page) => page.getByTestId("day-words");

test("shows the days and all six abilities, and a pointed row marks its corner", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(page.getByRole("heading", { level: 2, name: /^\d+ days with agents$/ })).toBeVisible();
  await expect(page.getByTestId("ability-rows").locator("tbody tr")).toHaveCount(6);
  await expect(page.getByTestId("my-constellation-missing")).toHaveCount(0);
  await page.getByTestId("ability-rows").locator('[data-ability="reaching"]').hover();
  await expect(page.getByTestId("ability-shape").locator("[data-marked]")).toHaveAttribute("data-ability", "reaching");
  await page.getByTestId("ability-shape").locator('[data-ability="teaching"] text').first().hover();
  await expect(page.getByTestId("ability-rows").locator("[data-marked]")).toHaveAttribute("data-ability", "teaching");
});

test("the grid is one Tab stop at today, and the keys walk its days", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.full);
  const grid = page.getByRole("grid");
  await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
  const today = grid.getByRole("gridcell", { name: /December 28/ });
  await today.focus();
  await expect(shownDay(page)).toContainText("December 28");
  await page.keyboard.press("ArrowUp");
  await expect(shownDay(page)).toContainText("December 27");
  await page.keyboard.press("ArrowLeft");
  await expect(shownDay(page)).toContainText("December 20");
  await page.keyboard.press("Home");
  await expect(shownDay(page)).toContainText("No record");
  await expect(grid.locator('[data-day="0"]')).toBeFocused();
  await page.keyboard.press("End");
  await expect(today).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("ability-rows").locator("tbody tr").first()).toBeFocused();
});

test("says what is missing, and draws no ability it cannot tell", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.gitOnly);
  await expect(page.getByTestId("ability-rows").locator("tbody tr")).toHaveCount(3);
  await page.getByTestId("my-constellation-missing").getByRole("link", { name: "Open Improve" }).click();
  await expect(page).toHaveURL(/\/architecture\/?\?view=improve/);
});

test("a first week has its days and says when abilities appear", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.sparse);
  await expect(page.getByRole("heading", { name: "2 days with agents" })).toBeVisible();
  await expect(page.getByTestId("abilities-not-yet")).toBeVisible();
  await expect(page.getByTestId("ability-shape")).toHaveCount(0);
});

test("with no record there is one sentence and the door to Work", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.empty);
  await expect(page.getByTestId("day-grid")).toHaveCount(0);
  await page.getByTestId("my-constellation-said").getByRole("link", { name: "Open Work" }).click();
  await expect(page).toHaveURL(/\/work-status/);
});

test("a refused read says why, and Try again reads anew", async ({ page }) => {
  let isRefused = true;
  await openMyConstellation(page, () => (isRefused ? { refused: { code: "vault-unreadable", class: "outside", retry: { kind: "ask" } } } : WORK_YEARS.full));
  await expect(page.getByText("The folder could not be opened.")).toBeVisible();
  isRefused = false;
  await page.getByTestId("my-constellation-try-again").click();
  await expect(page.getByTestId("abilities")).toBeVisible();
});

test("a person who leaves while the year is read and returns finds the same read, and its answer after", async ({ page }) => {
  let answer = (_: WorkYear) => {};
  const asked = await openMyConstellation(page, () => new Promise<WorkYear>((resolve) => (answer = resolve)));
  const tile = page.getByTestId("app-nav-rail-item-myConstellation");
  await expect(page.getByTestId("my-constellation-reading")).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("my-constellation-page")).toHaveCount(0);
  await tile.click();
  await expect(page.getByTestId("my-constellation-reading")).toBeVisible();
  answer(WORK_YEARS.full);
  await expect(page.getByTestId("abilities")).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("my-constellation-page")).toHaveCount(0);
  await tile.click();
  await expect(page.getByTestId("abilities")).toBeVisible();
  expect(asked()).toBe(1);
});
