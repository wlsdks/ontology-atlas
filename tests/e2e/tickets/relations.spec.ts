import { expect, test, type Page } from "@playwright/test";

import type { LeftGroup } from "../../../src/shared/contract/tickets";
import { waitFrames } from "../settle";
import { openTickets } from "./open-tickets";
import type { PlantedTickets } from "./ticket-fakes";

/** The tabs List and Relations: where they stand, what a press and Back lead to, and what keeps being left. */

const LONG_FOLDER = "/work/acme-storefront-platform-customer-ordering-monorepo";
const LANGUAGES = ["en", "ko", "ja", "zh"] as const;

const again = (about: string, ...lines: [ticket: string, text: string][]): LeftGroup => ({ about, tickets: lines.length, lines: lines.map(([ticket, text], at) => ({ ticket, line: `L${at + 5}`, text })) });

const twoGroups = (planted: PlantedTickets) => {
  if (planted.list.kind === "read") planted.list.keeps.groups.push(again("Speed with many orders", ["T-19", "Not measured with 10,000 orders"], ["T-18", "Not measured on a slow disk"], ["T-17", "Not measured twice"]));
};

const tab = (page: Page, name: "list" | "relations") => page.locator(`#tickets-tab-${name}`);
const groupRow = (page: Page, about: string) => page.getByTestId("tickets-left-again-groups").getByRole("button", { name: about });
const row = (page: Page, number: string) => page.getByTestId(`ticket-row-${number}`);
const opened = (page: Page) => page.getByTestId("ticket-open");
const query = (page: Page) => new URL(page.url()).search;

/** Gives the page `width` px, as what stands beside it does. */
async function pageOf(page: Page, width: number) {
  await page.addStyleTag({ content: `:root { --app-page-right-room: ${1728 - 52 - width}px !important; }` });
  await expect.poll(() => page.getByTestId("app-shell-body-slot").evaluate((pane) => pane.clientWidth)).toBe(width);
  await waitFrames(page, 2);
}

/** What stands in the bar, each by its box, and which of it runs into another or past the bar's end. */
const readBar = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>("[data-page-header-bar]")!;
    const box = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { name: element.getAttribute("data-testid") ?? element.textContent!, left, right, top, bottom };
    };
    const parts = ["[data-page-title]", "[data-testid=vault-switch-chip]", "[data-testid=tickets-tabs]", "[data-testid=page-list-button]", "[data-testid=ticket-agent]", "[data-testid=ticket-branch]"]
      .flatMap((selector) => [...bar.querySelectorAll(selector)])
      .filter((element) => element.getClientRects().length > 0)
      .map(box);
    const room = Number.parseFloat(getComputedStyle(bar).getPropertyValue("--app-title-bar-end-room")) || 0;
    const end = bar.getBoundingClientRect().right - Math.max(room, 20);
    const wrong = parts.flatMap((part, at) => [
      ...(part.right > end + 0.5 ? [`${part.name} runs past the bar's end`] : []),
      ...parts.slice(at + 1).filter((other) => part.right > other.left + 0.5 && other.right > part.left + 0.5 && part.bottom > other.top && other.bottom > part.top).map((other) => `${part.name} meets ${other.name}`),
    ]);
    const label = bar.querySelector<HTMLElement>("[data-chip-label]")!;
    const cuts = [label, ...label.children].filter((each) => each.scrollWidth > each.clientWidth).length;
    return { tabsAt: box(bar.querySelector("[data-testid=tickets-tabs]")!), where: bar.querySelector("[data-page-tabs]")!.getAttribute("data-page-tabs"), wrong, cuts };
  });

for (const locale of LANGUAGES) {
  test(`the tabs stand at one place on both, and nothing meets them, in ${locale}`, async ({ page }) => {
    await openTickets(page, "?ticket=T-24", (planted) => {
      twoGroups(planted);
      const branch = `feat/${"give-the-points-back-when-cancelled-".repeat(2)}`.slice(0, 70);
      if (planted.list.kind === "read") for (const read of planted.list.rows) if (read.kind === "ticket" && read.row.number === "T-24") read.row.branch = branch;
    }, 1728, { locale, root: LONG_FOLDER });
    for (const width of [1668, 1452, 1220, 980, 860, 788, 548]) {
      await pageOf(page, width);
      await tab(page, "list").click();
      await expect(opened(page)).toBeVisible();
      const onList = await readBar(page);
      expect(onList.wrong, `List at ${width}`).toEqual([]);
      expect(onList.where, `at ${width}`).toBe(width < 840 ? "below" : "bar");
      if (width >= 840) expect(onList.cuts, `the folder's name is cut once at ${width}`).toBe(1);
      await tab(page, "relations").click();
      await expect(page.getByTestId("tickets-relations")).toBeVisible();
      const onRelations = await readBar(page);
      expect(onRelations.wrong, `Relations at ${width}`).toEqual([]);
      expect(onRelations.tabsAt, `at ${width}`).toEqual(onList.tabsAt);
    }
  });
}

test("a tab is pressed or walked to in place, and List gets back what it had", async ({ page }) => {
  await openTickets(page, "?ticket=T-20", twoGroups);
  const steps = await page.evaluate(() => window.history.length);
  for (let round = 0; round < 2; round += 1) {
    await tab(page, "relations").click();
    await expect(groupRow(page, "Not tried")).not.toHaveAttribute("aria-current", "true");
    await expect(tab(page, "relations")).toBeFocused();
    expect(query(page)).toBe("?tab=relations");
    await page.keyboard.press("Tab");
    await expect(groupRow(page, "Not tried")).toBeFocused();
    await tab(page, "relations").press("ArrowLeft");
    await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
    await expect(tab(page, "list")).toBeFocused();
    expect(query(page)).toBe("?ticket=T-20");
  }
  expect(await page.evaluate(() => window.history.length)).toBe(steps);
});

test("the groups are walked by the arrow keys, and a ticket opened from one leads Back to it", async ({ page }) => {
  await openTickets(page, "?tab=relations", twoGroups);
  await groupRow(page, "Not tried").focus();
  await page.keyboard.press("ArrowDown");
  await expect(groupRow(page, "Speed")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(groupRow(page, "Speed")).toHaveAttribute("aria-current", "true");
  await expect(groupRow(page, "Speed")).toBeFocused();
  await expect(page.getByTestId("tickets-relations-page").getByRole("heading", { level: 2 })).toHaveText("Speed with many orders");
  for (let round = 0; round < 2; round += 1) {
    await page.getByTestId("tickets-left-again-ends").getByRole("button", { name: "T-19" }).click();
    await expect(opened(page)).toHaveAttribute("data-ticket", "T-19");
    await expect(row(page, "T-19")).toBeFocused();
    await page.goBack();
    await expect(groupRow(page, "Speed")).toHaveAttribute("aria-current", "true");
    await expect(groupRow(page, "Speed")).toBeFocused();
  }
});

test("the page left on a tab opens on it, and Back from there finds it although the rail's address names none", async ({ page }) => {
  await openTickets(page, "?ticket=T-20", twoGroups);
  for (let round = 0; round < 2; round += 1) {
    await tab(page, "relations").click();
    if (round === 0) await groupRow(page, "Not tried").click();
    await expect(groupRow(page, "Not tried")).toHaveAttribute("aria-current", "true");
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(page.getByTestId("tickets")).toBeHidden();
    await page.getByTestId("app-nav-rail-item-tickets").click();
    await expect(page.getByTestId("tickets-relations")).toBeVisible();
    await page.getByTestId("tickets-left-again-ends").getByRole("button", { name: "T-20" }).click();
    await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
    await page.goBack();
    await expect(groupRow(page, "Not tried")).toBeFocused();
    await tab(page, "list").click();
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(page.getByTestId("tickets")).toBeHidden();
    await page.getByTestId("app-nav-rail-item-tickets").click();
    await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
    // See all from an address that names nothing, and Back to the ticket.
    await page.getByTestId("ticket-left").getByRole("button", { name: "See all 3" }).click();
    await expect(groupRow(page, "Not tried")).toBeFocused();
    await page.goBack();
    await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
    await expect(row(page, "T-20")).toBeFocused();
  }
});

test("a group is settled and taken back, and one that becomes a ticket opens it in List", async ({ page }) => {
  const { planted, changed } = await openTickets(page, "?view=left-again&about=Speed with many orders", twoGroups);
  await expect(groupRow(page, "Speed")).toHaveAttribute("aria-current", "true");
  if (planted.list.kind !== "read") throw new Error("the shop's tickets are read");
  const { keeps } = planted.list;
  const [first, speed] = keeps.groups as [LeftGroup, LeftGroup];
  await page.getByRole("button", { name: "None needed" }).click();
  await expect(page.getByText("3 lines marked as not needed")).toBeVisible();
  keeps.groups = [first];
  changed();
  await expect(groupRow(page, "Speed")).toHaveCount(0);
  await expect(groupRow(page, "Not tried")).toBeFocused();
  await expect(page.getByRole("button", { name: "None needed" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(groupRow(page, "Not tried")).toHaveAttribute("aria-current", "true");
  keeps.groups = [];
  await page.getByRole("button", { name: "None needed" }).click();
  await expect(page.getByTestId("tickets-left-again-groups")).toHaveCount(0);
  await expect(tab(page, "relations")).toBeFocused();
  keeps.groups = [speed];
  changed();
  await groupRow(page, "Speed").click();
  await page.getByRole("button", { name: "Make a ticket" }).click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-25");
  await expect(row(page, "T-25")).toBeFocused();
  await page.goBack();
  await expect(page.getByTestId("tickets-relations")).toBeVisible();
});

test("a page with room for one thing opens the ticket and not the list, and one under the other a group comes into view", async ({ page }) => {
  await openTickets(page, "?ticket=T-20", twoGroups, 1040);
  await page.getByTestId("page-list-button").click();
  await expect(page.getByTestId("tickets-list")).toBeVisible();
  await tab(page, "relations").click();
  await groupRow(page, "Not tried").click();
  await page.getByTestId("tickets-left-again-ends").getByRole("button", { name: "T-19" }).click();
  await expect(opened(page)).toBeVisible();
  await expect(page.getByTestId("tickets-list")).toBeHidden();
  await expect(page.locator("#main")).toBeFocused();
  await page.setViewportSize({ width: 820, height: 420 });
  await tab(page, "relations").click();
  await groupRow(page, "Speed").click();
  const topOf = (id: string) => page.getByTestId(id).evaluate((element) => element.getBoundingClientRect().top);
  await expect.poll(async () => Math.round((await topOf("tickets-relations-page")) - (await topOf("tickets-relations")))).toBe(0);
});

test("without a ticket there are no tabs, also while the first one is written", async ({ page }) => {
  await openTickets(page, "?tab=relations", (planted) => {
    if (planted.list.kind === "read") Object.assign(planted.list, { rows: [], older: 0, keeps: { groups: [] } });
  });
  await expect(page.getByTestId("tickets-rule-text")).toBeVisible();
  await expect(page.getByTestId("tickets-tabs")).toHaveCount(0);
  await page.goto("/en/tickets/?view=new");
  await expect(page.getByTestId("ticket-new-asked")).toBeVisible();
  await expect(page.getByTestId("tickets-tabs")).toHaveCount(0);
});
