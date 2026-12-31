import { expect, test, type Page } from "@playwright/test";

import type { TicketRow } from "../../../src/shared/contract/tickets";
import { openTickets } from "./open-tickets";
import { outsideAnswers, settledLines } from "./outside-answers";
import type { PlantedTickets } from "./ticket-fakes";

/** A line of Relations leads to one ticket, and tells what came of it. */

const TAB = "?tab=relations";
const openLines = (page: Page, change: (planted: PlantedTickets) => void = () => {}, width?: number) => openTickets(page, TAB, (planted) => {
  planted.outside = outsideAnswers(Date.now()).lines;
  change(planted);
}, width);
const rowOf = (planted: PlantedTickets, number: string): TicketRow => {
  const read = planted.list.kind === "read" ? planted.list.rows.find((each) => each.kind === "ticket" && each.row.number === number) : undefined;
  if (read?.kind !== "ticket") throw new Error(`${number} is planted`);
  return read.row;
};
const withSettled = (planted: PlantedTickets) => { planted.outside = settledLines(Date.now(), rowOf(planted, "T-23")); };
const ticketsOf = ({ list }: PlantedTickets) => (list.kind === "read" ? list.rows.length : 0);

const line = (page: Page, number: number) => page.getByTestId("tickets-relations-lines").getByRole("button", { name: `${number}. ` });
const calmer = (page: Page) => page.getByTestId("tickets-relations-calmer").getByRole("button");
const act = (page: Page, name: "putOnMap" | "link" | "takeApart") => page.getByTestId(`tickets-line-act-${name}`);
const anyAct = (page: Page) => page.locator('[data-testid^="tickets-line-act-"]');
const draft = (page: Page) => page.getByTestId("tickets-line-draft");
const words = (page: Page) => draft(page).getByRole("textbox");
const make = (page: Page) => draft(page).getByRole("button", { name: "Make a ticket" });
const settling = (page: Page) => page.getByTestId("tickets-line-ticket");
const failure = (page: Page) => page.getByTestId("tickets-line-failure");

async function leaveAndReturn(page: Page) {
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("tickets")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await expect(page.getByTestId("tickets-relations")).toBeVisible();
}

test("the act says what the ticket will hold, writes one of two quick presses, and stays on the line, which names it", async ({ page }) => {
  const { planted } = await openLines(page);
  const before = ticketsOf(planted);
  await line(page, 3).click();
  await expect(anyAct(page)).toHaveText(["Link on the map", "Take the code apart"]);
  await expect(page.getByTestId("tickets-line-acts")).toContainText("Make a ticket to");
  await line(page, 1).click();
  await expect(anyAct(page)).toHaveText(["Put on the map", "Take the code apart"]);
  await act(page, "putOnMap").click();
  await expect(words(page)).toBeFocused();
  await expect(words(page)).toHaveValue("Tickets for “Checkout” often change src/mail/ too, and no concept on the map covers it. Read the code there, add a concept for it, and link the two.");
  await expect(draft(page)).toContainText("names both places and the 7 newest tickets");
  await words(page).fill("Name the mail folder on the map.");
  expect(ticketsOf(planted), "nothing is written without the press").toBe(before);
  await make(page).dblclick();
  await expect(settling(page)).toHaveText("T-25 Not begun");
  await expect(settling(page)).toBeFocused();
  await expect(anyAct(page)).toHaveCount(0);
  await expect(line(page, 1)).toHaveAccessibleName(/T-25 · Not begun$/);
  expect(ticketsOf(planted)).toBe(before + 1);
  expect(rowOf(planted, "T-25").title).toBe("Name the mail folder on the map.");
});

test("its ticket opens in List, says what it is to settle, and both ways lead back to the line, twice", async ({ page }) => {
  await openLines(page);
  await line(page, 1).click();
  await act(page, "takeApart").click();
  await make(page).click();
  for (let round = 0; round < 2; round += 1) {
    await settling(page).click();
    await expect(page.getByTestId("ticket-open")).toHaveAttribute("data-ticket", "T-25");
    await expect(page.locator('p[data-testid="ticket-settles"]')).toContainText("Tickets for “Checkout” often changed src/mail/ too.");
    const seenIn = page.getByTestId("ticket-seen-in");
    await expect(seenIn).toContainText("T-3");
    await expect(seenIn.getByRole("button")).toHaveText(["T-20"]);
    await seenIn.getByRole("button").click();
    await expect(page.getByTestId("ticket-open")).toHaveAttribute("data-ticket", "T-20");
    await page.goBack();
    await expect(page.getByTestId("ticket-open")).toHaveAttribute("data-ticket", "T-25");
    if (round === 0) await page.goBack();
    else await page.getByRole("button", { name: "Show in Relations" }).click();
    await expect(line(page, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(settling(page)).toHaveText("T-25 Not begun");
  }
});

test("typed words outlast a failure, a visit elsewhere and Cancel, and are not spent on another act", async ({ page }) => {
  const { planted } = await openLines(page, (each) => { each.refusesWrite = "ticket-not-saved"; });
  const before = ticketsOf(planted);
  await line(page, 1).click();
  await act(page, "takeApart").click();
  await words(page).fill("Split the mail from the checkout.");
  await make(page).click();
  await expect(failure(page)).toHaveText("The ticket could not be made. Your words are still here.");
  await expect(words(page)).toHaveValue("Split the mail from the checkout.");
  await leaveAndReturn(page);
  await expect(words(page)).toHaveValue("Split the mail from the checkout.");
  await draft(page).getByRole("button", { name: "Cancel" }).click();
  await expect(act(page, "takeApart")).toBeFocused();
  await act(page, "putOnMap").click();
  await expect(words(page)).toHaveValue(/^Tickets for/);
  await act(page, "takeApart").click();
  await expect(words(page)).toHaveValue("Split the mail from the checkout.");
  expect(ticketsOf(planted)).toBe(before);
  planted.refusesWrite = undefined;
  await make(page).click();
  await expect(settling(page)).toHaveText("T-25 Not begun");
});

test("a name with a hidden character is spelled out in the words, and a refused one is told as such", async ({ page }) => {
  await openLines(page, (each) => {
    each.refusesWrite = "ticket-not-nameable";
    if (each.outside.kind !== "told" || each.outside.standing.kind !== "lines") return;
    each.outside.standing.lines[1]!.to = { kind: "folder", folder: "src/\u202Eliam" };
  });
  await line(page, 2).click();
  await act(page, "putOnMap").click();
  await expect(words(page)).toHaveValue(/src\/\\u\{202e\}liam\//);
  await make(page).click();
  await expect(failure(page)).toContainText("one a ticket cannot hold");
  await expect(words(page)).toHaveValue(/liam/);
});

test("a line whose name no ticket can hold offers no act and says so", async ({ page }) => {
  await openLines(page, (each) => {
    if (each.outside.kind !== "told" || each.outside.standing.kind !== "lines") return;
    each.outside.standing.lines[0]!.work = { kind: "barred", why: "not-nameable" };
  });
  await line(page, 1).click();
  await expect(page.getByTestId("tickets-line-barred")).toContainText("No ticket can be made for this");
  await expect(anyAct(page)).toHaveCount(0);
});

test("where the line is gone, or has a ticket by now, it says so and writes nothing", async ({ page }) => {
  const { planted, changed } = await openLines(page, (each) => { each.refusesWrite = "ticket-not-there"; });
  await line(page, 1).click();
  await act(page, "takeApart").click();
  await words(page).fill("Mine");
  await make(page).click();
  await expect(failure(page)).toContainText("no longer on the list");
  await expect(words(page)).toHaveValue("Mine");
  withSettled(planted);
  if (planted.outside.kind === "told" && planted.outside.standing.kind === "lines") {
    const { standing } = planted.outside;
    standing.lines = standing.lines.map((each, at) => (at === 0 ? { ...each, work: standing.lines[1]!.work } : each));
  }
  changed();
  await expect(settling(page)).toHaveText("T-23 Working");
  await expect(failure(page)).toContainText("There is a ticket for this already");
  await expect(words(page)).toHaveValue("Mine");
  await expect(make(page)).toBeDisabled();
  await draft(page).getByRole("button", { name: "Cancel" }).click();
  await expect(settling(page)).toBeFocused();
});

test("a line tells its ticket's state, then the tickets since, and may have another once it is as often as before", async ({ page }) => {
  await openLines(page, withSettled);
  const since = page.getByTestId("tickets-line-since");
  await expect(line(page, 2)).toHaveAccessibleName(/T-23 · Working$/);
  await expect(line(page, 3)).toContainText("Since T-19, 1 of 5");
  await expect(line(page, 4)).toContainText("None merged since T-19 yet");
  await line(page, 2).click();
  await expect(settling(page)).toHaveText("T-23 Working");
  await expect(anyAct(page)).toHaveCount(0);
  await line(page, 3).click();
  await expect(since).toHaveText(/^Of the 5 tickets with this scope begun after its ticket T-19 was merged, 1 changed .+ too$/);
  await expect(anyAct(page)).toHaveCount(0);
  await expect(page.getByTestId("tickets-line-barred")).toContainText("once 8 of these tickets");
  await line(page, 4).click();
  await expect(since).toHaveText("No ticket with this scope begun after its ticket T-19 was merged has been merged yet");
  await expect(anyAct(page)).toHaveCount(0);
  await line(page, 5).click();
  await expect(since).toHaveText(/^Of the 9 tickets with this scope begun after its ticket T-19 was merged, 3 changed .+ too$/);
  await expect(anyAct(page)).toHaveCount(2);
  await leaveAndReturn(page);
  await expect(since).toHaveText(/^Of the 9 tickets with this scope begun after its ticket T-19 was merged, 3 changed .+ too$/);
  await since.getByRole("button", { name: "T-19" }).click();
  await expect(page.getByTestId("ticket-open")).toHaveAttribute("data-ticket", "T-19");
  await page.goBack();
  await expect(line(page, 5)).toBeFocused();
});

test("lines that went calmer stand in a list of their own, open from it, and offer nothing", async ({ page }) => {
  const { planted, changed } = await openLines(page, withSettled);
  await expect(calmer(page)).toHaveCount(2);
  await expect(page.getByTestId("tickets-relations-lines")).not.toContainText("1 of 20");
  await calmer(page).first().click();
  await expect(page.getByTestId("tickets-line-since")).toHaveText(/^Of the 20 tickets with this scope begun after its ticket T-19 was merged, 1 changed .+ too$/);
  await expect(anyAct(page)).toHaveCount(0);
  await expect(page.getByTestId("tickets-relations-picture").locator("[data-wire-weaker]")).toHaveCount(1);
  if (planted.outside.kind !== "told") throw new Error("lines are planted");
  planted.outside.standing = { kind: "no-line" };
  changed();
  await expect(page.getByTestId("tickets-relations-lines")).toHaveCount(0);
  await expect(calmer(page).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("tickets-line-since")).toBeVisible();
});

test("without a map only the code can be taken apart", async ({ page }) => {
  await openTickets(page, TAB, (planted) => { planted.outside = outsideAnswers(Date.now())["no-map"]; });
  await line(page, 1).click();
  await expect(anyAct(page)).toHaveText(["Take the code apart"]);
});

test("a weaker line with a ticket stands in sight, and leaves the fold no trace of it", async ({ page }) => {
  await openLines(page, (planted) => {
    withSettled(planted);
    if (planted.outside.kind !== "told" || planted.outside.standing.kind !== "lines") throw new Error("lines are planted");
    const { standing } = planted.outside;
    const [, onIt, since] = standing.lines;
    standing.weaker = [
      { ...onIt!, to: { kind: "folder", folder: "src/weak-on-it" } },
      { ...since!, to: { kind: "folder", folder: "src/weak-since" } },
      { ...since!, to: { kind: "folder", folder: "src/weak-alone" }, work: { kind: "none" } },
    ];
  });
  const lines = page.getByTestId("tickets-relations-lines");
  await expect(lines.getByRole("button")).toHaveCount(7);
  await expect(lines).toContainText("weak-on-it");
  await expect(lines).toContainText("weak-since");
  await expect(page.getByTestId("tickets-relations-weaker")).toHaveCount(0);
  await page.getByRole("button", { name: /1 more, less often/ }).click();
  await expect(page.getByTestId("tickets-relations-weaker").getByRole("button")).toHaveCount(1);
  await lines.getByRole("button").nth(5).click();
  await expect(settling(page)).toHaveText("T-23 Working");
});

test("without a map a ticket for a concept keeps the acts away, and says why", async ({ page }) => {
  await openTickets(page, TAB, (planted) => {
    planted.outside = outsideAnswers(Date.now())["no-map"];
    if (planted.outside.standing.kind === "lines") planted.outside.standing.lines[0]!.work = { kind: "barred", why: "needs-map" };
  });
  await line(page, 1).click();
  await expect(page.getByTestId("tickets-line-barred")).toContainText("Open the map");
  await expect(anyAct(page)).toHaveCount(0);
});

test("a line whose tickets since cannot be told of says so, and calls none of them unmerged or unchanged", async ({ page }) => {
  await openLines(page, (planted) => {
    withSettled(planted);
    if (planted.outside.kind !== "told" || planted.outside.standing.kind !== "lines") throw new Error("lines are planted");
    const { lines } = planted.outside.standing;
    lines[2]!.work = { kind: "since", ticket: "T-19", changed: 0, of: 0, untold: 8, barred: "too-few-since" };
    lines[3]!.work = { kind: "since", ticket: "T-19", changed: 1, of: 5, untold: 2, barred: "too-few-since" };
  });
  const since = page.getByTestId("tickets-line-since");
  await expect(line(page, 3)).toContainText("Since T-19, cannot tell of 8");
  await line(page, 3).click();
  await expect(since).toHaveText(/^Atlas cannot tell whether the 8 tickets with this scope begun after its ticket T-19 was merged changed .+, as files have moved or gone since$/);
  await line(page, 4).click();
  await expect(since).toHaveText(/^Of the 5 tickets .+ 1 changed .+ too\. It cannot be told of 2 more, as files have moved or gone since$/);
});
