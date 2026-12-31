import { expect, test, type Page } from "@playwright/test";

import { openTickets } from "./open-tickets";
import { outsideAnswers, type OutsideName } from "./outside-answers";

/** Where merged work often left its scope: what is opened, by what, and where Back and a visit elsewhere lead. */

const LINE = "capabilities/cart>capabilities/stock-reservation";
const openAt = (page: Page, search: string, answer: OutsideName = "lines", width?: number) => openTickets(page, search, (planted) => { planted.outside = outsideAnswers(Date.now())[answer]; }, width);
const line = (page: Page, number: number) => page.getByTestId("tickets-relations-lines").getByRole("button", { name: `${number}. ` });
const heading = (page: Page) => page.getByTestId("tickets-relations-page").getByRole("heading", { level: 2 });
const picture = (page: Page) => page.getByTestId("tickets-relations-picture");
const openedTicket = (page: Page) => page.getByTestId("ticket-open");
const search = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

test("a line is opened from the picture and from its row, and closed by the same press, Escape and the cross", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await picture(page).locator('[data-line-tag="3"]').click();
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "true");
  await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
  expect(search(page)).toEqual({ tab: "relations", line: LINE });
  await picture(page).locator('[data-line-tag="3"]').click();
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "false");

  await line(page, 1).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(line(page, 3)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
  await expect(line(page, 3), "the focus stays where the press was").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "false");
  await expect(line(page, 3)).toBeFocused();
  await page.keyboard.press("Space");
  await page.getByTestId("tickets-relations-close").click();
  await expect(line(page, 3), "the cross that had it is gone").toBeFocused();
  expect(search(page)).toEqual({ tab: "relations" });
});

test("a weaker line comes into the picture while it is open, and goes with it", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await expect(picture(page).locator("[data-wire-weaker]")).toHaveCount(0);
  await page.getByRole("button", { name: "12 more, less often" }).click();
  const weaker = page.getByTestId("tickets-relations-weaker").getByRole("button").first();
  await weaker.click();
  await expect(picture(page).locator("[data-wire-weaker]")).toHaveCount(1);
  await expect(heading(page)).toHaveText(/^6 of the 10 tickets/);
  await weaker.click();
  await expect(picture(page).locator("[data-wire-weaker]")).toHaveCount(0);
});

test("a part is found by words and opened, and its line leads on", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await page.getByTestId("tickets-relations-find").fill("coupon");
  const parts = page.locator("[data-part-row]");
  await expect(parts).toHaveCount(1);
  await parts.click();
  await expect(heading(page)).toHaveText("Coupon Redemption 24 tickets");
  await expect(heading(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(parts, "with the words still in the field").toHaveCount(1);
  await expect(parts).toBeFocused();
  await parts.click();
  await page.getByTestId("tickets-relations-page").getByRole("button", { name: /^5\. / }).click();
  await expect(line(page, 5)).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("tickets-relations-close").click();
  await page.getByTestId("tickets-relations-find").fill("nothing like it");
  await expect(parts).toHaveCount(0);
});

test("a ticket of a line opens in List, and Back leads to the line, twice", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await line(page, 3).click();
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "true");
  const behind = page.getByTestId("tickets-of-line").getByRole("button", { name: /^T-/ });
  await expect(behind).toHaveCount(49);
  for (let round = 0; round < 2; round += 1) {
    await page.getByTestId("tickets-relations-page").getByRole("button", { name: "T-720" }).first().click();
    await expect(page.getByTestId("tickets-relations")).toHaveCount(0);
    expect(search(page)).toEqual({ ticket: "T-720" });
    await page.goBack();
    await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
    await expect(line(page, 3)).toBeFocused();
  }
});

test("what was open is open after a visit elsewhere, unless the address names another or it is gone", async ({ page }) => {
  const { planted, changed } = await openAt(page, "?tab=relations");
  const leaveAndReturn = async () => {
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(page.getByTestId("tickets")).toBeHidden();
    await page.getByTestId("app-nav-rail-item-tickets").click();
    await expect(page.getByTestId("tickets-relations")).toBeVisible();
  };
  await line(page, 3).click();
  await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
  await leaveAndReturn();
  await expect(heading(page)).toHaveText(/^49 of the 62 tickets/);
  await line(page, 3).click();
  await page.locator('[data-part-row="capabilities/faq"]').click();
  await leaveAndReturn();
  await expect(heading(page)).toHaveText("FAQ 5 tickets");
  await page.getByTestId("tickets-relations-close").click();
  await leaveAndReturn();
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("tickets-relations-close")).toHaveCount(0);

  await line(page, 3).click();
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "true");
  if (planted.outside.kind !== "told" || planted.outside.standing.kind !== "lines") throw new Error("lines are planted");
  planted.outside.standing.lines.splice(2, 1);
  changed();
  await expect(page.getByTestId("tickets-relations-close")).toHaveCount(0);
  await expect(line(page, 3)).toHaveAttribute("aria-pressed", "false");
});

test("a first reading and a few tickets turn into lines while the tab is open", async ({ page }) => {
  const answers = outsideAnswers(Date.now());
  const { planted, changed } = await openAt(page, "?tab=relations", "reading");
  await expect(page.getByTestId("tickets-relations-page")).toContainText("1,200 of 30,000");
  planted.outside = answers.few;
  await expect(page.locator("[data-few-row]")).toHaveCount(5);
  await page.locator('[data-few-row="T-19"]').click();
  await expect(openedTicket(page)).toHaveAttribute("data-ticket", "T-19");
  await page.goBack();
  await expect(page.locator('[data-few-row="T-19"]')).toBeFocused();
  planted.outside = answers.lines;
  changed();
  await expect(line(page, 5)).toBeVisible();
  await expect(picture(page)).toBeVisible();
});

test("nothing is cut or lies over another, one below the other too, and the picture says nothing to a voice", async ({ page }) => {
  await openAt(page, `?tab=relations&line=${encodeURIComponent(LINE)}`, "lines", 1040);
  await expect(picture(page)).toHaveAttribute("aria-hidden", "true");
  for (const width of [1728, 1268, 1040, 820]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(heading(page)).toBeVisible();
    const wrong = await page.evaluate(() => {
      const wide = [...document.querySelectorAll<HTMLElement>('[data-testid="tickets-relations"], [data-testid="tickets-relations-page"], [data-testid="tickets-relations-list"]')].filter((each) => each.scrollWidth > each.clientWidth + 1).map((each) => `${each.dataset.testid} is wider than its place`);
      const rows = [...document.querySelectorAll('[data-testid="tickets-relations-lines"] [data-relation]')].map((row) => row.getBoundingClientRect().height);
      return [...wide, ...(new Set(rows).size === 1 ? [] : [`rows of ${rows.join()} px`])];
    });
    expect(wrong, `at ${width}`).toEqual([]);
  }
});

for (const state of ["none-merged", "none-lately"] as const) {
  test(`with nothing to compare (${state}) the way leads to List, twice, with the focus on its tab`, async ({ page }) => {
    await openAt(page, "?tab=relations", state);
    for (let round = 0; round < 2; round += 1) {
      await page.getByRole("button", { name: "Show the list" }).click();
      await expect(openedTicket(page)).toBeVisible();
      await expect(page.locator("#tickets-tab-list")).toBeFocused();
      await page.locator("#tickets-tab-relations").click();
    }
  });
}

test("the parts are walked in the order they are read, across and then down", async ({ page }) => {
  await openAt(page, "?tab=relations", "lines", 1512);
  const parts = page.locator("[data-part-row]");
  await parts.first().focus();
  const places: { row: number; column: number }[] = [];
  const boxes = await parts.evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect()).map(({ top, left }) => ({ top, left })));
  const [tops, lefts] = [[...new Set(boxes.map(({ top }) => top))].sort((a, b) => a - b), [...new Set(boxes.map(({ left }) => left))].sort((a, b) => a - b)];
  expect(lefts).toHaveLength(2);
  for (let step = 0; step < 4; step += 1) {
    const at = await page.evaluate(() => {
      const { top, left } = document.activeElement!.getBoundingClientRect();
      return { top, left };
    });
    places.push({ row: tops.indexOf(at.top), column: lefts.indexOf(at.left) });
    await page.keyboard.press("ArrowDown");
  }
  expect(places).toEqual([{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 1, column: 0 }, { row: 1, column: 1 }]);
  const counts = await parts.evaluateAll((rows) => rows.map((row) => Number.parseInt(row.textContent!, 10)));
  expect(counts).toEqual(counts.toSorted((a, b) => b - a));
});

test("a changed place no ticket had as its scope is opened from the picture, and closing it leads to its line", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await line(page, 1).focus();
  await picture(page).locator('[data-part="src/pricing/"]').click();
  await expect(heading(page)).toContainText("src/pricing/");
  await page.getByTestId("tickets-relations-close").click();
  await expect(line(page, 5)).toBeFocused();
});

for (const [state, locale] of [["lines", "en"], ["lines", "ko"], ["no-map", "en"], ["no-map", "ko"]] as const) {
  test(`each bar lies on its line, of a folder as of a concept, in ${state}, ${locale}`, async ({ page }) => {
    await openTickets(page, "?tab=relations", (planted) => { planted.outside = outsideAnswers(Date.now())[state]; }, 1040, { locale });
    for (const width of [1040, 1512]) {
      await page.setViewportSize({ width, height: 900 });
      const apart = await picture(page).evaluate((drawn) => {
        const middle = (element: Element) => {
          const { top, height } = element.getBoundingClientRect();
          return top + height / 2;
        };
        return [...drawn.querySelectorAll("[data-line-tag]")].map((tag) => {
          const { line } = tag.closest<HTMLElement>("[data-line]")!.dataset;
          const bar = [...drawn.querySelectorAll<HTMLElement>("[data-changed]")].find((piece) => piece.closest<HTMLElement>("[data-line]")!.dataset.line === line)!;
          return middle(bar) - middle(tag);
        });
      });
      expect(apart, `at ${width}`).toEqual(apart.map(() => 0));
    }
  });
}

test("a press moves the picture, and with less motion asked for it is at its end at once", async ({ page }) => {
  await openAt(page, "?tab=relations");
  await expect(line(page, 3)).toBeVisible();
  const movingAfterPress = () => page.evaluate(async () => {
    const drawn = document.querySelector('[data-testid="tickets-relations"]')!;
    drawn.querySelector<HTMLElement>('[data-testid="tickets-relations-lines"] [data-relation]')!.click();
    const moving = () => drawn.getAnimations({ subtree: true }).filter(({ effect }) => Number(effect?.getComputedTiming().duration) > 1).length;
    let most = 0;
    for (let frame = 0; frame < 6; frame += 1) {
      await new Promise(requestAnimationFrame);
      most = Math.max(most, moving());
    }
    return most;
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await movingAfterPress()).toBeGreaterThan(0);
  await expect(line(page, 1)).toHaveAttribute("aria-pressed", "true");
  await page.waitForFunction(() => document.querySelector('[data-testid="tickets-relations"]')!.getAnimations({ subtree: true }).length === 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await movingAfterPress()).toBe(0);
  await expect(line(page, 1)).toHaveAttribute("aria-pressed", "false");
});
