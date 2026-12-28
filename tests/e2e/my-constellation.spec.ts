import { expect, test, type Page } from "@playwright/test";

import type { WorkYear } from "../../src/shared/contract/agent-harness";
import type { AnswerOf } from "../helpers/fake-operations";
import { installDesktopRailRuntime, mountDesktopVault } from "./desktop-rail-arrival-harness";
import { fakeOperations } from "./fake-operations";
import { TODAY, WORK_YEARS } from "./work-year-fixture";

/** Opens the screen from its tile, with the year read `answer` gives; returns how often it was asked. */
async function openMyConstellation(page: Page, answer: () => AnswerOf<"agent_work_year"> | Promise<WorkYear>): Promise<() => number> {
  let asked = 0;
  await page.clock.setFixedTime(`${TODAY}T12:00:00`);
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
  await expect(page.getByTestId("my-constellation-counted")).toContainText(/from July \d+ to December 28/);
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

test("a day's words stand whole beside the edge of a year that scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openMyConstellation(page, () => WORK_YEARS.full);
  const view = (await page.getByTestId("day-grid-scroller").boundingBox())!;
  const cells = await page.getByRole("gridcell").evaluateAll((all) => all.map((cell) => cell.getBoundingClientRect().left));
  const inView = cells.flatMap((left, index) => (left > view.x + 24 && left < view.x + view.width - 42 ? [index] : []));
  for (const index of [inView[0]!, inView.at(-1)!]) {
    await page.locator(`[data-day="${index}"]`).hover();
    const words = (await shownDay(page).boundingBox())!;
    expect(words.x).toBeGreaterThanOrEqual(view.x);
    expect(words.x + words.width).toBeLessThanOrEqual(view.x + view.width);
  }
});

test("where nothing could be counted the page says so and why, and opens Work second", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.empty);
  await expect(page.getByRole("heading", { name: "No day could be counted yet" })).toBeVisible();
  await expect(page.getByTestId("my-constellation-missing").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Open Work" })).toBeVisible();
});

test("with no record there is one sentence and the door to Work", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.noDay);
  await expect(page.getByRole("heading", { name: "No day with an agent is recorded here yet" })).toBeVisible();
  await expect(page.getByTestId("day-grid")).toHaveCount(0);
  await page.getByTestId("my-constellation-said").getByRole("link", { name: "Open Work" }).click();
  await expect(page).toHaveURL(/\/work-status/);
});

test("a refused read says why, and Try again reads anew", async ({ page }) => {
  let isRefused = true;
  await openMyConstellation(page, () => (isRefused ? { refused: { code: "vault-unreadable", class: "outside", retry: { kind: "ask" } } } : WORK_YEARS.full));
  await expect(page.getByText("The folder could not be opened.")).toBeVisible();
  const status = page.getByTestId("my-constellation-status");
  await expect(status).toHaveText("");
  isRefused = false;
  await page.getByTestId("my-constellation-try-again").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("abilities")).toBeVisible();
  await expect(page.getByRole("heading", { name: /days with agents$/ })).toBeFocused();
  await expect(status).toHaveText(/days with agents$/);
});

test("a first read that broke off at Git offers Try again on its own line", async ({ page }) => {
  let year: WorkYear = WORK_YEARS.tooSlow;
  await openMyConstellation(page, () => year);
  year = WORK_YEARS.full;
  await page.getByTestId("my-constellation-missing").getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("ability-rows").locator("tbody tr")).toHaveCount(6);
  await expect(page.getByTestId("my-constellation-missing")).toHaveCount(0);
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
