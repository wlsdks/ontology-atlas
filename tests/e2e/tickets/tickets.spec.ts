import { expect, test, type Page } from "@playwright/test";

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { openMapOnApp } from "../map/open-map-on-app";
import { shopTickets } from "./shop-tickets";
import { ticketFakes, type PlantedTickets } from "./ticket-fakes";

/** Tickets as a person uses it: what waits comes first, a press writes, and what moves is seen to move. */

async function openTickets(page: Page, search = "", change: (planted: PlantedTickets) => void = () => {}, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: storefrontSampleFiles() } });
  const planted = shopTickets(Date.now());
  change(planted);
  const tickets = ticketFakes(planted);
  await fakeOperations(page, tickets.fakes);
  await openMapOnApp(page, "/en/topology/?guides=off");
  await page.goto(`/en/tickets/${search}`);
  await expect(page.getByTestId("tickets")).toBeVisible();
  return tickets;
}

const row = (page: Page, number: string) => page.getByTestId(`ticket-row-${number}`);
const opened = (page: Page) => page.getByTestId("ticket-open");

test("the ticket that waits is open first, and an answer given here lets it go", async ({ page }) => {
  await openTickets(page);
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-24");
  const question = page.getByTestId("ticket-question");
  await expect(question.getByRole("heading")).toHaveText("Give the points back at once, or after the refund?");
  await question.getByRole("button", { name: "Answer in words" }).click();
  await page.keyboard.type("At once, but tell the customer");
  // What is half written stays while another ticket is looked at.
  await row(page, "T-20").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
  await row(page, "T-24").click();
  await expect(question.getByRole("textbox")).toHaveValue("At once, but tell the customer");
  await question.getByRole("button", { name: "Send" }).click();
  await expect(question).toBeHidden();
});

test("a new ticket keeps its words while the person is on another screen, then stands in the list", async ({ page }) => {
  await openTickets(page);
  await page.getByTestId("tickets-new").click();
  const asked = page.getByTestId("ticket-new-asked");
  await expect(asked).toBeFocused();
  await expect(page.getByTestId("ticket-new-make")).toBeDisabled();
  await asked.fill("Show the delivery day in the cart");
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("tickets")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await expect(asked).toHaveValue("Show the delivery day in the cart");
  await asked.fill("x".repeat(301));
  await expect(page.getByTestId("ticket-new").getByRole("alert")).toHaveText("Up to 300 characters. 1 over.");
  await asked.fill("Show the delivery day in the cart");
  await page.getByTestId("ticket-new-make").click();
  await expect(page.getByTestId("ticket-not-taken")).toContainText("Nobody has taken it yet");
  await expect(row(page, "T-25")).toHaveAttribute("aria-current", "true");
  await page.getByTestId("tickets-new").click();
  await expect(asked).toHaveValue("");
});

test("what a finished ticket left becomes a ticket, or is said not to be needed and taken back", async ({ page }) => {
  await openTickets(page, "?ticket=T-20");
  const left = page.getByTestId("ticket-left");
  await left.getByTestId("ticket-left-L2").getByRole("button", { name: "Make a ticket" }).click();
  await expect(left.getByTestId("ticket-settled-L2")).toContainText("Became T-25");
  await left.getByTestId("ticket-left-L3").getByRole("button", { name: "Not needed" }).click();
  await left.getByTestId("ticket-settled-L3").getByRole("button").click();
  await expect(left.getByTestId("ticket-left-L3")).toBeVisible();
  // The line several tickets left leads to all of them.
  await left.getByTestId("ticket-left-L1").getByRole("button", { name: "See all 3" }).click();
  await expect(page.getByTestId("tickets-left-again-ends")).toContainText("Not tried with a real card");
});

test("a ticket tears once, as its work is merged before the person's eyes, and not a line of it moves", async ({ page }) => {
  const { planted, changed } = await openTickets(page, "?ticket=T-23");
  const paper = page.getByTestId("ticket-paper");
  await expect(paper).not.toHaveAttribute("data-torn");
  const tops = () => paper.locator(".paper-ticket-line").evaluateAll((lines) => lines.map((line) => Math.round(line.getBoundingClientRect().top)));
  const joined = await tops();
  const working = planted.opened["T-23"]!;
  if (working.kind !== "open") throw new Error("T-23 is planted open");
  Object.assign(working.ticket.row, { state: "merged", landedAt: new Date().toISOString() });
  changed();
  await expect(paper).toHaveAttribute("data-torn");
  await expect(paper.locator(".paper-ticket-tear")).toHaveCount(1);
  expect(await tops()).toEqual(joined);
  await expect(page.locator('[data-ticket-group="merged-today"]')).toContainText("Hold a reservation");

  await row(page, "T-24").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-24");
  await row(page, "T-23").click();
  await expect(paper).toHaveAttribute("data-torn");
  await expect(paper.locator(".paper-ticket-tear")).toHaveCount(0);
});

test("the list is walked and searched from the keyboard, and coming back opens what was open", async ({ page }) => {
  await openTickets(page);
  await row(page, "T-24").focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "T-23")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-23");
  await page.getByTestId("tickets-find").press("Enter");
  await expect(page.getByTestId("tickets-find-words")).toBeFocused();
  await page.keyboard.type("coupon");
  await expect(row(page, "T-20")).toBeHidden();
  await expect(row(page, "T-22")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row(page, "T-20")).toBeVisible();
  await expect(page.getByTestId("tickets-find")).toBeFocused();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("tickets")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-23");
});

test("the first screen shows the rule word for word before it is added", async ({ page }) => {
  await openTickets(page, "", (planted) => {
    if (planted.list.kind === "read") Object.assign(planted.list, { rows: [], older: 0 });
  });
  await expect(page.getByTestId("tickets-rule-text")).toContainText("Before changing files, write a ticket with `start_ticket`.");
  await page.getByTestId("tickets-rule-add").click();
  await expect(page.getByTestId("tickets-rule-says")).toContainText("The rule is in AGENTS.md already");
  await page.getByTestId("tickets-first-without").click();
  await expect(page.getByTestId("work-without-ticket")).toContainText("fix/account-closure-copy");
});

test("a narrow window shows the ticket or the list, and a removed ticket can be put back", async ({ page }) => {
  await openTickets(page, "?ticket=T-21", undefined, 820);
  await expect(page.getByTestId("ticket-not-taken")).toBeVisible();
  await expect(page.getByTestId("tickets-list")).toBeHidden();
  await page.getByTestId("ticket-remove").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-24");
  await page.getByTestId("page-list-button").click();
  await expect(row(page, "T-21")).toHaveCount(0);
  await page.getByRole("button", { name: "Put back" }).click();
  await row(page, "T-21").click();
  await expect(page.getByTestId("ticket-not-taken")).toBeVisible();
});
