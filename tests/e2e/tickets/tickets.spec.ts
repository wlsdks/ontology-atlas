import { expect, test, type Locator, type Page } from "@playwright/test";

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { openMapOnApp } from "../map/open-map-on-app";
import { shopTickets, stepsDone, type Did } from "./shop-tickets";
import { countedOver, ticketFakes, type PlantedTickets } from "./ticket-fakes";

/** Tickets as a person uses it: what waits comes first, a press writes, and what moves is seen to move. */

async function openTickets(page: Page, search = "", change: (planted: PlantedTickets) => void = () => {}, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: storefrontSampleFiles() } });
  const planted = shopTickets(Date.now());
  change(planted);
  const tickets = ticketFakes(countedOver(planted, storefrontSampleFiles()));
  await fakeOperations(page, tickets.fakes);
  await openMapOnApp(page, "/en/topology/?guides=off");
  await page.goto(`/en/tickets/${search}`);
  await expect(page.getByTestId("tickets")).toBeVisible();
  // The launch cover holds the page inert while it names a slow opening, so a row under it takes no focus yet.
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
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

const linked = (page: Page) => page.getByTestId("ticket-linked");
/** The numbers of the linked tickets on show, from the first one. */
const linkedNumbers = (page: Page) => linked(page).locator("[data-linked]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-linked")));

test("a ticket made from a line that was left is linked with the one that left it, and Back returns from there", async ({ page }) => {
  await openTickets(page, "?ticket=T-20");
  await expect(linked(page)).toHaveCount(0);
  await page.getByTestId("ticket-left-L2").getByRole("button", { name: "Make a ticket" }).click();
  await expect(linked(page).locator('[data-linked="T-25"]')).toContainText("Took up: “The reason is not in the export yet”");
  await row(page, "T-25").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-25");
  await expect(linked(page)).toContainText("Left over: “The reason is not in the export yet”");
  await expect(linked(page).locator('[aria-current="true"]')).toContainText("This ticket");
  await expect(linked(page).locator('[data-linked="T-20"]')).toContainText("Merged");
  await linked(page).getByRole("button", { name: "T-20" }).click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
  await expect(page.getByTestId("ticket-standing")).toBeInViewport();
  await page.goBack();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-25");
});

/** Makes T-20 of one line of each of `many` older tickets, all of them merged. */
function madeOfMany(planted: PlantedTickets, many: number) {
  const made = planted.opened["T-20"]!;
  if (made.kind !== "open") throw new Error("T-20 is planted open");
  const line = made.ticket.left[0]!;
  for (let at = 1; at <= many; at += 1) {
    const number = `T-${at}`;
    const text = `What ${number} left`;
    made.ticket.from.push({ ticket: number, line: "L1", text });
    planted.opened[number] = { kind: "open", ticket: { ...made.ticket, row: { ...made.ticket.row, number, title: `Work of ${number}` }, from: [], left: [{ ...line, text, settled: { kind: "by-ticket", settledAt: new Date().toISOString(), ticket: "T-20" } }] } };
  }
}

test("every line a ticket was made of is reached by one press, and nothing moves as they are read", async ({ page }) => {
  let answer = () => {};
  const isHeld = new Promise<void>((resolve) => { answer = resolve; });
  const { fakes } = await openTickets(page, "?ticket=T-24", (planted) => madeOfMany(planted, 14));
  const links = fakes.ticket_links!;
  await fakeOperations(page, { ...fakes, ticket_links: async (input) => { await isHeld; return links(input); } });
  await page.goto("/en/tickets/?ticket=T-20");
  await expect(linked(page)).toContainText("What T-14 left");
  await expect(linked(page)).not.toContainText("Work of T-14");
  const tops = () => opened(page).locator("h1, h2, h3, li").evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().top)));
  const before = await tops();
  expect(before.length).toBeGreaterThan(5);
  answer();
  await expect(linked(page)).toContainText("Work of T-14");
  expect(await tops()).toEqual(before);
  expect(await linkedNumbers(page)).toEqual(["T-12", "T-13", "T-14", "T-20"]);
  await linked(page).getByRole("button", { name: "Show 11 earlier tickets" }).click();
  for (let at = 1; at <= 14; at += 1) await expect(linked(page).locator(`[data-linked="T-${at}"]`)).toContainText(`Left over: “What T-${at} left”`);
  // The press stands far down the page, and the ticket it opens begins at its top.
  await linked(page).getByRole("button", { name: /^T-14/ }).click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-14");
  await expect(page.getByTestId("ticket-standing")).toBeInViewport();
});

/** Whether the row or name that holds `element` lies inside the pane that scrolls it, and how far that is scrolled. */
const inPane = (element: Locator) => element.evaluate((node) => {
  let pane = node.parentElement!;
  while (!/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement!;
  const [box, view] = [(node.closest("[data-linked]") ?? node).getBoundingClientRect(), pane.getBoundingClientRect()];
  return { isInside: box.top >= view.top - 1 && box.bottom <= Math.min(view.bottom, innerHeight) + 1, scrolled: pane.scrollTop };
});

test("by keyboard a linked ticket is read from its name, and Back returns to the row that was pressed", async ({ page }) => {
  await openTickets(page, "?ticket=T-20", (planted) => madeOfMany(planted, 14));
  const pressed = linked(page).locator('[data-linked="T-1"]').getByRole("button");
  const name = page.locator('[data-testid="ticket-open"][data-ticket="T-1"] h2');
  await linked(page).getByRole("button", { name: "Show 11 earlier tickets" }).press("Enter");
  await pressed.focus();
  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key);
    await expect(name).toBeFocused();
    await expect(name).toHaveCSS("outline-style", "none");
    expect((await inPane(name)).scrolled).toBe(0);
    await page.goBack();
    await expect(pressed).toBeFocused();
    expect(await inPane(pressed)).toEqual({ isInside: true, scrolled: expect.any(Number) });
    expect((await inPane(pressed)).scrolled).toBeGreaterThan(0);
  }
  await page.goForward();
  await expect(name).toBeFocused();
  // Forward too comes to a row, where the ticket was left by one.
  const onward = linked(page).locator('[data-linked="T-20"]').getByRole("button");
  await onward.press("Enter");
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");
  await page.goBack();
  await expect(onward).toBeFocused();
  await page.goBack();
  await expect(pressed).toBeFocused();
  await page.goForward();
  await expect(onward).toBeFocused();
  expect((await inPane(onward)).isInside).toBe(true);
  // Focus the person put elsewhere stays there.
  await row(page, "T-22").focus();
  await page.goBack();
  await expect(linked(page).locator('[data-linked="T-1"]')).toContainText("Work of T-1");
  await expect(row(page, "T-22")).toBeFocused();
});

/** Makes T-20 of a line of T-14, that of one of T-13, and so on down to T-1. */
function madeInAChain(planted: PlantedTickets) {
  const made = planted.opened["T-20"]!;
  if (made.kind !== "open") throw new Error("T-20 is planted open");
  const line = made.ticket.left[0]!;
  made.ticket.from.push({ ticket: "T-14", line: "L1", text: "What T-14 left" });
  for (let at = 1; at <= 14; at += 1) {
    const number = `T-${at}`;
    const by = at === 14 ? "T-20" : `T-${at + 1}`;
    const from = at === 1 ? [] : [{ ticket: `T-${at - 1}`, line: "L1", text: `What T-${at - 1} left` }];
    planted.opened[number] = { kind: "open", ticket: { ...made.ticket, row: { ...made.ticket.row, number, title: `Work of ${number}` }, from, left: [{ ...line, text: `What ${number} left`, settled: { kind: "by-ticket", settledAt: new Date().toISOString(), ticket: by } }] } };
  }
}

test("Back returns to the row that was pressed in a chain, also once the rows before it come", async ({ page }) => {
  const { fakes } = await openTickets(page, "?ticket=T-20", madeInAChain);
  const links = fakes.ticket_links!;
  let hold: Promise<void> | undefined;
  await fakeOperations(page, { ...fakes, ticket_links: async (input) => { await hold; return links(input); } });
  const pressed = linked(page).locator('[data-linked="T-14"]').getByRole("button");
  await expect(linked(page).locator('[data-linked="T-12"]')).toContainText("Work of T-12");
  await pressed.press("Enter");
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-14");
  let answer = () => {};
  hold = new Promise<void>((resolve) => { answer = resolve; });
  await page.goBack();
  await expect(pressed).toBeFocused();
  await expect(linked(page).locator('[data-linked="T-12"]')).toHaveCount(0);
  expect((await inPane(pressed)).isInside).toBe(true);
  answer();
  await expect(linked(page).locator('[data-linked="T-12"]')).toContainText("Work of T-12");
  await expect(pressed).toBeFocused();
  expect((await inPane(pressed)).isInside).toBe(true);
});

test("Back to a linked ticket that is in view moves nothing", async ({ page }) => {
  await openTickets(page, "?ticket=T-20", (planted) => madeOfMany(planted, 14));
  await page.setViewportSize({ width: 1440, height: 1800 });
  const first = linked(page).locator('[data-linked="T-12"]');
  const pressed = first.getByRole("button");
  await expect(first).toContainText("Work of T-12");
  // The first row stands in view, and the rows under it still leave the pane something to scroll.
  const { y, height } = (await first.boundingBox())!;
  await page.setViewportSize({ width: 1440, height: Math.ceil(y + height) + 80 });
  await pressed.press("Enter");
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-12");
  await page.goBack();
  await expect(pressed).toBeFocused();
  expect(await inPane(pressed)).toEqual({ isInside: true, scrolled: 0 });
});

test("a linked ticket that cannot be shown takes focus on the name that says so", async ({ page }) => {
  await openTickets(page, "?ticket=T-20", (planted) => {
    const made = planted.opened["T-20"]!;
    if (made.kind !== "open") throw new Error("T-20 is planted open");
    made.ticket.from.push({ ticket: "T-15", line: "L1", text: "What T-15 left" });
  });
  await linked(page).locator('[data-linked="T-15"]').getByRole("button").press("Enter");
  await expect(page.getByTestId("ticket-unreadable")).toBeVisible();
  await expect(page.locator("h2:focus")).toContainText("T-15");
  await page.goBack();
  await expect(linked(page).locator('[data-linked="T-15"]').getByRole("button")).toBeFocused();
});

test("a ticket tears once, as its work is merged before the person's eyes, and nothing on it moves", async ({ page }) => {
  const { planted, changed } = await openTickets(page, "?ticket=T-23");
  const paper = page.getByTestId("ticket-paper");
  await expect(paper).not.toHaveAttribute("data-torn");
  const tops = () => paper.locator("h3, li").evaluateAll((lines) => lines.map((line) => Math.round(line.getBoundingClientRect().top)));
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

test("an answer is read whole before it is chosen, however long it is", async ({ page }) => {
  const long = "After the refund, together with the money, because the payment company gives the money back first and the points would otherwise be spent twice";
  await openTickets(page, "", (planted) => {
    for (const ask of planted.asks) if (ask.what.kind === "choice") ask.what.questions[0]!.options = [{ label: long, description: "They come back together with the money." }, { label: "At_once_and_without_any_space_in_the_words_of_the_answer_that_an_agent_may_send_too", description: "" }];
  });
  for (const width of [1440, 1040, 820]) {
    await page.setViewportSize({ width, height: 900 });
    const answer = page.getByTestId("ticket-question").getByRole("button", { name: long });
    await expect(answer).toBeVisible();
    const cut = await page.getByTestId("ticket-question").locator("li").evaluateAll((tiles) => tiles.flatMap((tile) => [tile, ...tile.querySelectorAll("button, span")]).filter((each) => each.scrollWidth > each.clientWidth + 1 && getComputedStyle(each).display !== "inline").length);
    expect(cut).toBe(0);
  }
});

test("every changed file is drawn, also where the map does not have the places of the scope", async ({ page }) => {
  await openTickets(page, "", (planted) => {
    const waiting = planted.opened["T-24"]!;
    if (waiting.kind !== "open" || waiting.ticket.changes.kind !== "read") throw new Error("T-24 is planted open");
    const gone = { kind: "concept", concept: "capabilities/left-the-map" } as const;
    waiting.ticket.mayChange[0] = gone;
    waiting.ticket.row.places[0] = gone;
    waiting.ticket.changes.places[0]!.of = { kind: "scope", place: gone };
  });
  const paper = page.getByTestId("ticket-paper");
  const places = paper.getByRole("button", { expanded: false });
  for (let shut = await places.count(); shut > 0; shut -= 1) await places.first().click();
  await expect(paper.locator(".ticket-file")).toHaveCount(6);
  await expect(paper.locator("[data-place=left-the-map]")).toContainText("not on the map");
  await expect(paper).toContainText("Files not compared with the scope");
});

test("a line another agent wrote names it, and a line of the ticket's own agent names nobody", async ({ page }) => {
  await openTickets(page, "?ticket=T-20");
  const named = opened(page).getByText("by Codex", { exact: true });
  await expect(named).toHaveCount(3);
  const why = page.getByTestId("ticket-why").getByRole("listitem");
  await expect(why.filter({ hasText: "Found" })).toContainText("by Codex");
  await expect(why.filter({ hasText: "Decided" })).not.toContainText("by Codex");
});

test("what the agent did stands first beside why, and a ticket without such a line keeps the plain title", async ({ page }) => {
  await openTickets(page, "?ticket=T-20");
  await expect(opened(page).getByRole("heading", { name: "What and why" })).toBeVisible();
  await expect(page.getByTestId("ticket-why").getByRole("listitem").first()).toContainText("The cancel page asks for a reason");
  await row(page, "T-24").click();
  await expect(opened(page).getByRole("heading", { name: "Why it was done this way" })).toBeVisible();
});

test("the state, the parts of a ticket and its history are told apart, and the part that was open stays from ticket to ticket", async ({ page }) => {
  await openTickets(page, "?ticket=T-20");
  await expect(page.getByTestId("ticket-standing")).toContainText("Merged");
  await expect(row(page, "T-23")).toContainText("Working");
  await page.getByTestId("ticket-tab-history").click();
  const history = page.getByTestId("ticket-history");
  await expect(history.getByRole("heading").first()).toHaveText("Merged");
  await expect(history.getByRole("heading").last()).toHaveText("Began");
  await expect(history.getByRole("link", { name: "test(orders): cover each reason" })).toHaveAttribute("href", /\/git\/?\?commit=/);
  await row(page, "T-23").click();
  await expect(page.getByTestId("ticket-standing")).toContainText("Running tests");
  await expect(history).toContainText("feat/shop-23");
  await page.getByTestId("ticket-tab-plan").click();
  await expect(page.getByTestId("ticket-now")).toHaveText(/Running tests\s*for \d+ s/);
});

const checks = (page: Page) => page.getByTestId("ticket-checks").locator("[data-check]");
const standsOf = (page: Page) => checks(page).evaluateAll((rows) => rows.map((row) => `${row.getAttribute("data-check")} ${row.getAttribute("data-stands")}`));

test("what was checked since the last edit is told by kind, and only a command that nothing hides behind is green", async ({ page }) => {
  await openTickets(page, "?ticket=T-23");
  await expect(page.getByTestId("ticket-checks")).toContainText("Counted from hold.ts, edited 2 min ago");
  await expect.poll(() => standsOf(page)).toEqual(["test running", "typecheck passed", "lint outdated"]);
  await expect(checks(page).filter({ hasText: "Type check" })).toContainText("Passed 1 min ago");
  await expect(checks(page).filter({ hasText: "Lint" })).toContainText("Needs a new run");
});

test("a check that ends in a pipe is not called passed, though its step shows no pipe", async ({ page }) => {
  await openTickets(page, "?ticket=T-23", (planted) => {
    const test: Did = { minutes: 1, tookS: 20, tool: "Bash", words: "pnpm test", full: "pnpm test | tail -5", kind: "test", failed: false };
    Object.assign(planted, stepsDone(Date.now(), [test]));
  });
  await expect.poll(() => standsOf(page)).toEqual(["test not-known"]);
  await expect(checks(page)).toContainText("pnpm test | tail -5");
  await expect(checks(page)).toContainText("Ended, outcome not known");
});

test("the last quarter of an hour is walked by the arrow keys, and each block lights its line", async ({ page }) => {
  await openTickets(page, "?ticket=T-23");
  await page.getByTestId("ticket-tab-history").focus();
  await page.keyboard.press("ArrowRight");
  const activity = page.getByTestId("ticket-activity");
  await expect(page.getByTestId("ticket-tab-activity")).toBeFocused();
  await expect(activity.locator("[data-says]")).toHaveText("The tests passed after failing 2 times, and are running again");
  await expect(page.getByTestId("ticket-steps").getByRole("listitem")).toHaveCount(24);
  await page.keyboard.press("Tab");
  await expect(activity.getByRole("button", { name: /^Tests, pnpm vitest run .*Running/ })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(activity.getByRole("button", { name: /^Type check, pnpm typecheck, Passed/ })).toBeFocused();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await expect(activity.locator("[data-line][data-pointed]")).toHaveCount(1);
  await expect(activity.locator("[data-line][data-pointed]")).toContainText("pnpm typecheck");

  // A ticket whose agent waits has no such part; the choice is kept past it.
  await row(page, "T-24").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-24");
  await expect(page.getByTestId("ticket-tab-activity")).toHaveCount(0);
  await expect(page.getByTestId("ticket-tab-plan")).toHaveAttribute("aria-selected", "true");
  await row(page, "T-23").click();
  await expect(page.getByTestId("ticket-tab-activity")).toHaveAttribute("aria-selected", "true");
});

test("a place the plan did not name stands first and says so, and a narrow window sets the stub over the places", async ({ page }) => {
  await openTickets(page, "?ticket=T-24");
  const places = page.getByTestId("ticket-paper").locator("[data-place]");
  await expect(places.first()).toContainText("Not in the plan");
  await expect(places.filter({ hasText: "Not in the plan" })).toHaveCount(1);
  const halves = () => page.getByTestId("ticket-paper").locator("[data-half]").evaluateAll((both) => both.map((half) => { const { left, top } = half.getBoundingClientRect(); return { left: Math.round(left), top: Math.round(top) }; }));
  const [wideStub, widePlaces] = await halves();
  expect(widePlaces!.top).toBe(wideStub!.top);
  await page.setViewportSize({ width: 700, height: 900 });
  await expect.poll(async () => { const [stub, below] = await halves(); return below!.left === stub!.left && below!.top > stub!.top; }).toBe(true);
});

test("a condition is ticked before the person's eyes while its agent works, and says what changed since", async ({ page }) => {
  const { planted, changed } = await openTickets(page, "?ticket=T-23");
  const conditions = opened(page).getByRole("listitem");
  const first = conditions.filter({ hasText: "A seat stays taken" });
  const second = conditions.filter({ hasText: "It is free again" });
  await expect(opened(page)).toContainText("1 of 2 checked");
  await expect(first).toContainText("passes with the clock moved ten minutes");
  await expect(first).toContainText("2 files changed since it was checked");
  await expect(second.locator("[data-result]")).toHaveAttribute("data-result", "open");

  const working = planted.opened["T-23"]!;
  if (working.kind !== "open") throw new Error("T-23 is planted open");
  Object.assign(working.ticket.doneWhen[1]!, { met: "met", how: "left the page in a second window", checkedAt: new Date().toISOString(), changedSince: 0 });
  changed();
  await expect(opened(page)).toContainText("2 of 2 checked");
  await expect(second.locator("[data-result]")).toHaveAttribute("data-result", "met");
  await expect(second.getByTestId("ticket-changed-since")).toHaveCount(0);

  await page.getByTestId("ticket-tab-history").click();
  await expect(page.getByTestId("ticket-history").getByRole("heading", { name: "Condition checked" })).toHaveCount(3);
});
