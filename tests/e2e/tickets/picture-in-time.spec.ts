import { expect, test, type Page } from "@playwright/test";

import { AXE_PATH } from "../axe-source-path";
import { waitForAnimationsDone } from "../settle";
import { openTickets } from "./open-tickets";
import { olderTickets } from "./over-time-answers";
import { heading, inTime, leaveAndReturn, listsPress, panel } from "./relations-panel";

/** The picture of Relations: which tickets ran at once, and which later one changed the code of which. */

const TAB = "?tab=relations";
const says = (page: Page) => page.getByTestId("tickets-picture-says");
const rewrite = (page: Page, pair: string) => page.locator(`[data-rewrite="${pair}"]`);
const scrolled = (page: Page) => page.getByTestId("tickets-picture-window").evaluate((element) => element.scrollTop);
const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);
const boxOf = async (page: Page, number: string) => (await inTime(page, number).boundingBox())!;

test("tickets stand where they ran, two that ran at once side by side, and a line leads into the one that was changed", async ({ page }) => {
  await openTickets(page, TAB);
  await expect(says(page)).toHaveAttribute("data-says", "why");
  const [working, resting, done, older] = [await boxOf(page, "T-23"), await boxOf(page, "T-22"), await boxOf(page, "T-20"), await boxOf(page, "T-18")];
  expect(Math.abs(working.x - resting.x), "both go on").toBeGreaterThan(Math.min(working.width, resting.width));
  expect(done.y).toBeGreaterThan(working.y);
  expect(older.y).toBeGreaterThan(done.y);
  await expect(rewrite(page, "T-20 T-18")).toHaveCount(1);
  await expect(rewrite(page, "T-22 T-18"), "four lines are too few to draw").toHaveCount(0);
  await expect(inTime(page, "T-20")).toHaveAccessibleName(/^T-20, Ask for a reason when an order is cancelled.+Changed T-18, T-19/);
});

test("a press lights a ticket and those it has a line with, moves none, and the same press, the ground and Escape close it", async ({ page }) => {
  await openTickets(page, TAB, undefined, 1728);
  const before = await boxOf(page, "T-18");
  for (const close of [() => inTime(page, "T-20").click(), () => page.getByTestId("tickets-picture").click({ position: { x: 4, y: 300 } }), () => page.keyboard.press("Escape")]) {
    await inTime(page, "T-20").click();
    await expect(panel(page)).toBeVisible();
    await expect(inTime(page, "T-20")).toHaveAttribute("data-emphasis", "pressed");
    await expect(inTime(page, "T-18")).toHaveAttribute("data-emphasis", "lit");
    await expect(inTime(page, "T-18")).toContainText("46");
    await expect(inTime(page, "T-22")).toHaveAttribute("data-emphasis", "dim");
    expect(await boxOf(page, "T-18")).toEqual(before);
    expect(query(page)).toEqual({ tab: "relations", ticket: "T-20" });
    await close();
    await expect(panel(page)).toBeHidden();
    await expect(inTime(page, "T-20")).toHaveAttribute("aria-expanded", "false");
    expect(query(page)).toEqual({ tab: "relations" });
  }
  await expect(inTime(page, "T-20")).toBeFocused();
});

test("the panel tells whose code was changed and what was left, leads to the other ticket, and to List and back, twice", async ({ page }) => {
  await openTickets(page, TAB);
  await inTime(page, "T-20").click();
  await expect(heading(page)).toHaveText("Ask for a reason when an order is cancelled");
  await expect(page.getByTestId("tickets-panel-changed").getByRole("button")).toHaveCount(2);
  await expect(page.getByTestId("tickets-panel-left")).toContainText("Not read aloud by a screen reader");
  await expect(page.getByTestId("tickets-panel-places")).toContainText("3 files");
  await page.getByTestId("tickets-panel-changed").getByRole("button", { name: /Round points down/ }).click();
  await expect(heading(page)).toBeFocused();
  await expect(heading(page)).toHaveText("Round points down to whole ones");
  await expect(page.getByTestId("tickets-panel-changed-by").getByRole("button"), "the four lines without a line in the picture too").toHaveCount(2);
  for (let round = 0; round < 2; round += 1) {
    await page.getByTestId("tickets-panel-to-list").click();
    await expect(page.getByTestId("ticket-open")).toHaveAttribute("data-ticket", "T-18");
    await page.goBack();
    await expect(heading(page)).toHaveText("Round points down to whole ones");
    await expect(heading(page)).toBeFocused();
  }
});

test("the keys walk the picture from its one stop, and open and close a ticket", async ({ page }) => {
  await openTickets(page, TAB);
  await expect(inTime(page, "T-20")).toBeVisible();
  await page.locator("#tickets-tab-relations").focus();
  await page.keyboard.press("Tab");
  await expect(listsPress(page)).toBeFocused();
  await page.keyboard.press("Tab");
  const at = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.inTime);
  await expect.poll(at).toBe("T-21");
  const walked = new Set<string | undefined>();
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("ArrowDown");
    walked.add(await at());
  }
  expect(walked.size).toBeGreaterThan(2);
  expect(walked.has(undefined), "the focus stays on a ticket").toBe(false);
  const last = (await at())!;
  await page.keyboard.press("Enter");
  await expect(inTime(page, last)).toHaveAttribute("aria-expanded", "true");
  await expect(inTime(page, last)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(inTime(page, last)).toHaveAttribute("aria-expanded", "false");
  await expect(inTime(page, last)).toBeFocused();
});

test("lines come once Git has told of all of them, a voice hears it, and no ticket is there twice", async ({ page }) => {
  const { planted } = await openTickets(page, TAB, (each) => { each.overTime!.isReading = true; });
  await expect(says(page)).toHaveAttribute("data-says", "reading");
  await expect(page.locator("[data-rewrite]")).toHaveCount(0);
  const count = await page.locator("[data-in-time]").count();
  planted.overTime!.isReading = false;
  await expect(says(page)).toHaveAttribute("data-says", "why");
  await expect(rewrite(page, "T-20 T-18")).toHaveCount(1);
  await expect(page.getByTestId("tickets-relations-says")).not.toBeEmpty();
  await expect(page.locator("[data-in-time]")).toHaveCount(count);
});

test("a new ticket waits for the next visit, while the state of one that goes on is told in place", async ({ page }) => {
  const { planted, changed } = await openTickets(page, TAB);
  await expect(inTime(page, "T-23")).toContainText("Working");
  if (planted.list.kind !== "read") throw new Error("the shop's tickets are read");
  const working = planted.list.rows.flatMap((read) => (read.kind === "ticket" && read.row.number === "T-23" ? [read.row] : []))[0]!;
  planted.list.rows.unshift({ kind: "ticket", row: { ...working, number: "T-26", title: "Print the receipt" } });
  working.state = "at-rest";
  working.agentNow = "nobody-seen";
  changed();
  await expect(inTime(page, "T-23")).not.toContainText("Working");
  await expect(inTime(page, "T-26")).toHaveCount(0);
  await leaveAndReturn(page);
  await expect(inTime(page, "T-26")).toBeVisible();
});

test("tickets that cannot be read say why, and are read again at a press", async ({ page }) => {
  const { planted } = await openTickets(page, TAB, (each) => { each.overTime!.unread = "unreadable"; });
  const again = page.getByTestId("tickets-relations").getByRole("button", { name: "Read again" });
  await expect(again).toBeVisible();
  planted.overTime!.unread = undefined;
  await again.click();
  await expect(inTime(page, "T-20")).toBeVisible();
});

test("where Git could not be asked the page says that, and draws the lines after a press", async ({ page }) => {
  const { planted } = await openTickets(page, TAB, (each) => { each.overTime!.isGitUnread = true; });
  await expect(says(page)).toHaveAttribute("data-says", "gitUnread");
  planted.overTime!.isGitUnread = false;
  await says(page).getByRole("button", { name: "Read again" }).click();
  await expect(says(page)).toHaveAttribute("data-says", "why");
  await expect(rewrite(page, "T-20 T-18")).toHaveCount(1);
});

test("Escape gives the focus back to the ticket that was open, also after it was scrolled far away", async ({ page }) => {
  await openTickets(page, TAB, (planted) => { planted.overTime!.more = olderTickets(Date.now(), 250); });
  await inTime(page, "T-20").click();
  await panel(page).getByRole("button", { name: "Open in List" }).focus();
  await page.getByTestId("tickets-picture-window").evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(3_000);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(inTime(page, "T-20")).toBeFocused();
});

test("a stub says how long its ticket took, and how many lines while a press lights it", async ({ page }) => {
  await openTickets(page, TAB);
  const took = inTime(page, "T-18").locator("[data-took]");
  await expect(took).toHaveText("1h");
  await expect(inTime(page, "T-23").locator("[data-took]")).toHaveCount(0);
  await inTime(page, "T-20").click();
  await expect(took).toHaveCount(0);
  const lines = inTime(page, "T-18").locator("[data-lines]");
  await expect(lines, "the word does not fit a stub at the left").toHaveText("46");
  expect(await lines.evaluate((words) => words.scrollWidth <= words.clientWidth && words.getClientRects().length === 1)).toBe(true);
  await page.setViewportSize({ width: 640, height: 900 });
  await expect(inTime(page, "T-18")).toHaveAttribute("data-form", "narrow");
  await expect(lines).toHaveText("46 lines");
});

test("nothing around words that stay in sight is moved by a transform, which the app's engine would leave out", async ({ page }) => {
  await openTickets(page, TAB, (planted) => { planted.overTime!.more = olderTickets(Date.now(), 60); });
  await expect(inTime(page, "T-20")).toBeVisible();
  const moved = await page.getByTestId("tickets-picture-window").evaluate((window) => {
    const around: string[] = [];
    for (const part of window.querySelectorAll("*")) {
      if (getComputedStyle(part).position !== "sticky") continue;
      for (let element: Element | null = part; element && element !== window; element = element.parentElement) {
        const { transform, translate, scale, rotate } = getComputedStyle(element);
        if ([transform, translate, scale, rotate].some((value) => value !== "none")) around.push(element.outerHTML.slice(0, 120));
      }
    }
    return around;
  });
  expect(moved).toEqual([]);
});

const number = (page: Page, from: string, to: string) => page.locator(`[data-far-from="${from}"][data-far-to="${to}"]`);
/** So far from the top of the picture's window `ticket` stands, as a part of its height. */
const downTheWindow = async (page: Page, ticket: string) => {
  const [window, box] = [(await page.getByTestId("tickets-picture-window").boundingBox())!, await boxOf(page, ticket)];
  return (box.y - window.y) / window.height;
};

test("tickets too far apart for a line name each other, a number leads to its ticket, and Escape leads back, twice", async ({ page }) => {
  await openTickets(page, TAB, (planted) => {
    planted.overTime!.more = olderTickets(Date.now(), 200);
    planted.overTime!.rewrites.push({ later: "T-20", earlier: "T-1100", lines: 90 });
  });
  await expect(rewrite(page, "T-20 T-18")).toHaveCount(1);
  await expect(rewrite(page, "T-20 T-1100")).toHaveCount(0);
  await number(page, "T-20", "T-1100").hover();
  await expect(page.locator(".atlas-tooltip")).toContainText("Say step 1100 of the order in the words the buyer knows, 90 lines");
  await page.getByTestId("tickets-picture-window").evaluate((element) => element.scrollTo({ top: 60 }));
  await expect.poll(() => scrolled(page)).toBe(60);
  for (let time = 0; time < 2; time += 1) {
    await number(page, "T-20", "T-1100").click();
    await expect(heading(page)).toHaveText("Say step 1100 of the order in the words the buyer knows");
    await expect(inTime(page, "T-1100")).toBeFocused();
    await expect.poll(async () => Math.abs((await downTheWindow(page, "T-1100")) - 1 / 3)).toBeLessThan(0.02);
    await expect(number(page, "T-1100", "T-20")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(inTime(page, "T-20")).toBeFocused();
    expect(await scrolled(page)).toBe(60);
  }
});

test("a number of a ticket that is not there yet loads down to it, and of one far below shows the picture of its day", async ({ page }) => {
  const [nextPage, farBelow] = ["T-4500", "T-2000"];
  await openTickets(page, TAB, (planted) => {
    const more = olderTickets(Date.now(), 4_000, { everyMinutes: 25 });
    planted.overTime!.more = more;
    planted.overTime!.rewrites.push({ later: "T-20", earlier: nextPage, lines: 90 }, { later: "T-20", earlier: farBelow, lines: 80 });
    if (planted.list.kind === "read") planted.list.older = 4_000;
    const like = planted.opened["T-18"]!;
    for (const { number: of, title, beganAt, endedAt } of more) if ((of === nextPage || of === farBelow) && like.kind === "open") planted.opened[of] = { ...like, ticket: { ...like.ticket, row: { ...like.ticket.row, number: of, title, beganAt, landedAt: endedAt, report: { kind: "closed", closedAt: endedAt!, left: 0 } } } };
  }, 1728);
  const newest = page.getByTestId("tickets-picture-newest");
  for (const [to, isOnItsDay] of [[nextPage, false], [farBelow, true]] as const) {
    await number(page, "T-20", to).click();
    await expect(heading(page)).toHaveText(`Say step ${to.slice(2)} of the order in the words the buyer knows`);
    await expect(inTime(page, to)).toBeFocused();
    await expect(inTime(page, to)).toBeInViewport();
    await expect(newest).toHaveCount(isOnItsDay ? 1 : 0);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(newest).toHaveCount(0);
    await expect(inTime(page, "T-20")).toBeFocused();
    await expect(inTime(page, "T-20")).toBeInViewport();
  }
});

test("without a line to draw the page says so", async ({ page }) => {
  await openTickets(page, TAB, (planted) => { planted.overTime!.rewrites = []; });
  await expect(says(page)).toHaveAttribute("data-says", "none");
});

test("a large set goes on downward, and its strip of days leads to one and back to the newest", async ({ page }) => {
  await openTickets(page, TAB, (planted) => {
    planted.overTime!.more = olderTickets(Date.now(), 4_000, { everyMinutes: 25 });
    if (planted.list.kind === "read") planted.list.older = 4_000;
  }, 1512);
  const strip = page.getByTestId("tickets-day-strip");
  await expect(strip).toBeVisible();
  const window = page.getByTestId("tickets-picture-window");
  const height = await window.evaluate((element) => element.scrollHeight);
  const drawn = await page.locator("[data-in-time]").count();
  expect(drawn, "only those near the window are in the page").toBeLessThan(200);
  await window.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await expect.poll(() => window.evaluate((element) => element.scrollHeight)).toBeGreaterThan(height);

  const box = (await strip.boundingBox())!;
  await strip.click({ position: { x: 60, y: box.height / 2 } });
  const newest = page.getByTestId("tickets-picture-newest");
  await expect(newest).toBeVisible();
  await expect(inTime(page, "T-23")).toHaveCount(0);
  await expect(page.locator("[data-in-time]").first()).toBeVisible();
  await newest.click();
  await expect(inTime(page, "T-23")).toBeVisible();
  await expect(newest).toHaveCount(0);
});

test("a visit elsewhere gives back the ticket that was open and the place scrolled to", async ({ page }) => {
  await openTickets(page, TAB, (planted) => { planted.overTime!.more = olderTickets(Date.now(), 200); });
  await expect(inTime(page, "T-23")).toBeVisible();
  await page.getByTestId("tickets-picture-window").evaluate((element) => element.scrollTo({ top: 700 }));
  await expect.poll(() => scrolled(page)).toBe(700);
  await page.locator("[data-in-time]").filter({ hasText: "of the order" }).nth(20).click();
  await expect(panel(page)).toBeVisible();
  const [top, ticket] = [await scrolled(page), query(page).ticket];
  await leaveAndReturn(page);
  await expect(inTime(page, ticket!)).toHaveAttribute("aria-expanded", "true");
  expect(await scrolled(page)).toBe(top);
});

test("an address opens a ticket of long ago, and a page without room for the panel beside it shows it over the picture", async ({ page }) => {
  await openTickets(page, `${TAB}&ticket=T-18`, undefined, 840);
  await expect(inTime(page, "T-18")).toHaveAttribute("data-emphasis", "pressed");
  await expect(heading(page)).toHaveText("Round points down to whole ones");
  const [stage, over] = [(await page.getByTestId("tickets-relations").boundingBox())!, (await panel(page).boundingBox())!];
  expect(over.x).toBeGreaterThanOrEqual(stage.x);
  expect(over.x + over.width).toBeLessThanOrEqual(stage.x + stage.width);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways).toBe(0);
});

test("a press moves the picture, and with less motion asked for nothing moves", async ({ page }) => {
  await openTickets(page, TAB);
  await expect(inTime(page, "T-20")).toBeVisible();
  /** What is under way in the frames after a press, by what it changes. */
  const changesAfterPress = () => page.evaluate(async () => {
    const drawn = document.querySelector('[data-testid="tickets-relations"]')!;
    drawn.querySelector<HTMLElement>('[data-in-time="T-20"]')!.click();
    const changes = new Set<string>();
    for (let frame = 0; frame < 6; frame += 1) {
      await new Promise(requestAnimationFrame);
      for (const { effect, playState } of drawn.getAnimations({ subtree: true })) {
        const { duration, iterations } = effect!.getComputedTiming();
        if (playState !== "running" || iterations === Infinity || Number(duration) <= 1) continue;
        for (const keyframe of (effect as KeyframeEffect).getKeyframes()) for (const name of Object.keys(keyframe)) changes.add(name);
      }
    }
    return [...changes].filter((name) => !["offset", "computedOffset", "easing", "composite"].includes(name));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await changesAfterPress()).toContain("transform");
  await expect(panel(page)).toBeVisible();
  await waitForAnimationsDone(page.getByTestId("tickets-relations"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await changesAfterPress();
  expect(still.filter((name) => name !== "opacity"), "only the panel fades").toEqual([]);
  await expect(panel(page)).toBeHidden();
});

test.describe("the picture, a ticket and the lists are legible and named", () => {
  // The installed app's content security policy refuses the inline axe script.
  test.use({ bypassCSP: true });
  type Axe = { run: (root: string, options: object) => Promise<{ violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] }> };
  const faults = async (page: Page) => {
    await waitForAnimationsDone(page.locator("body"));
    if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE_PATH });
    return page.evaluate(async () => {
      const { violations } = await (window as unknown as { axe: Axe }).axe.run('[data-testid="tickets-relations"]', { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] });
      return violations.flatMap(({ id, nodes }) => nodes.map(({ html, failureSummary }) => `${id} ${html} ${failureSummary}`));
    });
  };
  for (const locale of ["en", "ko", "ja", "zh"] as const) {
    test(`in ${locale}`, async ({ page }) => {
      await openTickets(page, TAB, undefined, 1440, { locale });
      await expect(inTime(page, "T-20")).toBeVisible();
      expect(await faults(page)).toEqual([]);
      await inTime(page, "T-20").click();
      await expect(page.getByTestId("tickets-panel-left")).toBeVisible();
      expect(await faults(page)).toEqual([]);
      await listsPress(page).click();
      await expect(page.getByTestId("tickets-for-person-list")).toBeVisible();
      expect(await faults(page)).toEqual([]);
    });
  }
});
