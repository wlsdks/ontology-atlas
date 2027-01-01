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

/** What of the places is cut or runs under the search. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const nav = document.querySelector('[data-testid="git-places"]')!;
    const end = document.querySelector('[data-testid="git-commit-search-open"]')?.getBoundingClientRect().left ?? nav.closest("[id]")!.getBoundingClientRect().right;
    const presses = [...nav.querySelectorAll<HTMLElement>("[data-place]")];
    const cut = presses.filter((press) => [press, ...press.querySelectorAll<HTMLElement>("[data-place-name]:not(.sr-only) > :first-child, [data-place-count]")].some((part) => part.clientWidth > 1 && part.scrollWidth > part.clientWidth));
    return { cut: cut.map((press) => press.dataset.place), isUnderSearch: presses.at(-1)!.getBoundingClientRect().right > end };
  });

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

for (const locale of FIT_LOCALES) {
  test(`no name and no number is cut beside an open commit (${locale})`, async ({ page }) => {
    await openPlaces(page, { locale, files: 240, waiting: 12, failed: 12 });
    await place(page, "history").click();
    await page.locator('[data-testid="git-tree-row"] [data-row-index]').first().click();
    await expect(page.getByTestId("git-commit-heading")).toBeVisible();
    await expect(places(page)).toContainText("99+");
    await expect(place(page, "changes")).toHaveAccessibleName(/240/);
    expect(await tooWide(page)).toEqual({ cut: [], isUnderSearch: false });
  });

  test(`of five places beside an open page only the open name may be cut (${locale})`, async ({ page }) => {
    await openPlaces(page, { locale, files: 240, waiting: 12, failed: 12, hasAllPlaces: true });
    await place(page, "agents").click();
    await expect(page.getByTestId("git-agents-facts")).toBeVisible();
    await expect(places(page).getByRole("button")).toHaveCount(5);
    const { cut, isUnderSearch } = await tooWide(page);
    expect(cut.filter((key) => key !== "agents")).toEqual([]);
    expect(isUnderSearch).toBe(false);
    for (const key of ["changes", "history", "github", "ontology"]) await expect(place(page, key).locator("[data-place-glyph]")).toBeVisible();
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
