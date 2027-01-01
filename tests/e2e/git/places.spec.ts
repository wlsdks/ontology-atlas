import { expect, test, type Page } from "@playwright/test";

import { hashAt } from "../../helpers/branch-tree";
import { FIT_LOCALES } from "../locales";
import { ZONE } from "./github-answers";
import { openPlaces } from "./places-world";

/** Git while no sidebar stands beside it: its own places are presses over the list, where a hand finds them again. */
test.use({ timezoneId: ZONE });

const places = (page: Page) => page.getByTestId("git-places");
const place = (page: Page, key: string) => places(page).locator(`[data-place="${key}"]`);
const headRoom = (page: Page, under: string) =>
  page.evaluate((selector) => document.querySelector(selector)!.getBoundingClientRect().top - document.querySelector('[data-testid="git-bar"]')!.getBoundingClientRect().bottom, under);
const boxes = (page: Page) => places(page).getByRole("button").evaluateAll((presses) => presses.map((press) => { const { x, y, width } = press.getBoundingClientRect(); return [x, y, width]; }));

/** How the places lie over the list: what is cut, runs past the line's end or lost its name, and what touches the head's edges. */
const laidOut = (page: Page) =>
  page.evaluate(() => {
    const head = document.querySelector('[data-testid="git-head-line"]')!.getBoundingClientRect();
    const nav = document.querySelector('[data-testid="git-places"]')!;
    const search = document.querySelector('[data-testid="git-commit-search-open"]')?.getBoundingClientRect();
    const end = Math.min(nav.getBoundingClientRect().right, search?.left ?? Infinity);
    const presses = [...nav.querySelectorAll<HTMLElement>("[data-place]")];
    const isWhole = (part: HTMLElement) => part.clientWidth > 1 && part.scrollWidth <= part.clientWidth;
    const faulty = presses.filter((press) => press.getBoundingClientRect().right > end || ![press, ...press.querySelectorAll<HTMLElement>("[data-place-name], [data-place-name] > :first-child, [data-place-count]")].every(isWhole));
    const tops = [...new Set(presses.map((press) => press.getBoundingClientRect().top - head.top))];
    return { faulty: faulty.map((press) => press.dataset.place), tops, height: head.height, searchTop: search ? search.top - head.top : null };
  });
const openNewest = async (page: Page) => {
  await page.locator('[data-testid="git-tree-row"] [data-row-index]').first().click();
  await expect(page.getByTestId("git-commit-heading")).toBeVisible();
};

test("each place is one press away in a place of its own, which has the focus once it is open", async ({ page }) => {
  await openPlaces(page);
  /** The room over the first thing under each head, as it was before the places stood there. */
  const UNDER = { changes: ['[data-testid="git-head-line"] + *', 44], history: ['[data-testid="git-tree-heading"]', 52], github: ['[data-testid="git-github-line"]', 72] } as const;
  await place(page, "changes").click();
  const stood = await boxes(page);
  expect(stood).toHaveLength(3);
  for (const key of ["history", "github", "changes"] as const) {
    await place(page, key).click();
    await expect(place(page, key)).toHaveAttribute("aria-current", "page");
    await expect(place(page, key)).toBeFocused();
    const [under, room] = UNDER[key];
    await expect.poll(() => headRoom(page, under)).toBe(room);
    expect(await boxes(page), key).toEqual(stood);
  }
  await expect(places(page).getByRole("button", { name: "Changes, 1 file", exact: true })).toBeVisible();
  await expect(places(page).getByRole("button", { name: "GitHub, 1 Needs approval, 1 Failed", exact: true })).toBeVisible();
});

test("a sidebar beside the page leaves no places over the list, and one laid over it hides them", async ({ page }) => {
  await openPlaces(page, { isPanelOpen: false });
  await expect(page.getByTestId("git-side")).toBeVisible();
  await expect(places(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(places(page)).toBeVisible();
  await page.getByTestId("git-side-open").click();
  await expect(page.getByTestId("git-side")).toBeVisible();
  await expect(places(page)).toBeHidden();
});

test("four places beside an open commit keep their names on one line, level with the search", async ({ page }) => {
  await openPlaces(page, { places: 4, waiting: 0, failed: 0 });
  await place(page, "history").click();
  await openNewest(page);
  await expect(places(page).getByRole("button")).toContainText(["Changes", "History", "GitHub", "Ontology"]);
  expect(await laidOut(page)).toEqual({ faulty: [], tops: [10], height: 44, searchTop: 10 });
});

for (const locale of FIT_LOCALES) {
  test(`what does not fit beside an open page goes to a second line, whole and in one spot whichever place is open (${locale})`, async ({ page }) => {
    await openPlaces(page, { locale, files: 240, waiting: 12, failed: 12, places: 5 });
    await place(page, "history").click();
    await openNewest(page);
    await expect(places(page).getByRole("button")).toHaveCount(5);
    await expect(places(page)).toContainText("99+");
    await expect(place(page, "changes")).toHaveAccessibleName(/240/);
    expect(await laidOut(page)).toEqual({ faulty: [], tops: [10, 40], height: 74, searchTop: 10 });
    const stood = await boxes(page);
    for (const key of ["agents", "changes"] as const) {
      await place(page, key).click();
      await expect(place(page, key)).toHaveAttribute("aria-current", "page");
      expect(await laidOut(page), key).toEqual({ faulty: [], tops: [10, 40], height: 74, searchTop: null });
      expect(await boxes(page), key).toEqual(stood);
    }
  });
}

test("under a branch of another day the commits of today have their day's name again", async ({ page }) => {
  await openPlaces(page);
  await place(page, "history").click();
  const row = (n: number) => page.locator(`[data-testid="git-tree-row"][data-commit="${hashAt(n)}"]`);
  const again = page.getByTestId("git-day").first();
  await expect(again).toHaveText("Today");
  await expect(row(90).getByTestId("git-row-time")).toHaveText("12/21");
  const ends = async (part: ReturnType<typeof row>) => { const { y, height } = (await part.boundingBox())!; return { top: y, bottom: y + height }; };
  const [branch, day, next] = [await ends(row(90)), await ends(again), await ends(row(2))];
  expect([day.top, next.top]).toEqual([branch.bottom, day.bottom]);
});

const authors = (page: Page) => page.getByTestId("git-row-author");
const lefts = (page: Page) => authors(page).evaluateAll((cells) => [...new Set(cells.map((cell) => { const text = document.createRange(); text.selectNodeContents(cell.querySelector("[data-author-name]")!); return Math.round(text.getBoundingClientRect().x * 10) / 10; }))]);

test("in a wide list the authors stand in one column, which a hover moves nowhere and a long sentence gives way to", async ({ page }) => {
  await openPlaces(page);
  await place(page, "history").click();
  await expect(authors(page).first()).toBeVisible();
  const column = await lefts(page);
  expect(column).toHaveLength(1);
  const row = page.locator(`[data-testid="git-tree-row"][data-commit="${hashAt(3)}"]`);
  const widthOfName = () => row.locator("[data-author-name]").evaluate((name) => name.clientWidth);
  const whole = await widthOfName();
  await row.hover();
  await expect(row.getByTestId("git-row-menu")).toHaveCSS("opacity", "1");
  expect(await lefts(page)).toEqual(column);
  expect(await widthOfName(), "the name ends before the menu").toBe(whole - 32);
  const sentence = (await row.locator("[data-sentence]").boundingBox())!;
  expect(sentence.x + sentence.width).toBeLessThan(column[0]!);
  await expect(authors(page).filter({ hasText: /^Me$/ })).toHaveCount(0);
});

test("beside an open commit no author is drawn, and a title that fits is whole", async ({ page }) => {
  await openPlaces(page);
  await place(page, "history").click();
  await openNewest(page);
  await expect(authors(page).filter({ visible: true })).toHaveCount(0);
  const row = page.locator(`[data-testid="git-tree-row"][data-commit="${hashAt(5)}"]`);
  await expect(row.locator("[data-row-index]")).toHaveAccessibleDescription(/A person with a name/);
  const { cut, room } = await row.locator("[data-sentence]").evaluate((sentence) => ({ cut: sentence.scrollWidth > sentence.clientWidth, room: sentence.parentElement!.clientWidth }));
  expect({ cut, isBeside: room < 300 }).toEqual({ cut: false, isBeside: true });
});

test("between the two widths the author follows the sentence, as wide as its name", async ({ page }) => {
  await openPlaces(page, { isPanelOpen: false, width: 700, files: 0 });
  await expect(authors(page).first()).toBeVisible();
  const gaps = await authors(page).evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().x - cell.parentElement!.querySelector("[data-sentence]")!.getBoundingClientRect().right)));
  expect(new Set(gaps)).toEqual(new Set([12]));
  await expect(authors(page).first().locator("svg")).toBeVisible();
});
