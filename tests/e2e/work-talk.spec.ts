import { expect, test, type Page } from "@playwright/test";

import type { TalkLine } from "../../src/shared/contract/task-asks";

import { askOf } from "./work-asks-fixture";
import { answeredTalk, openAskOf, openTalk, person, PICTURES, SAID, shopTalk, step, stepBody, teller, words } from "./work-talk-fixture";
import { FIVE } from "./monitor-sessions-fixture";
import { askNow, bridgeCalls, failOnConsoleNoise } from "./work-status-bridge";

/**
 * A task's conversation over its agent's terminal, with the app's answers stubbed: what stands where, what a turn to the
 * terminal and back leaves as it was, and where the page stands as text comes. What each line says is decided and proven
 * in `model/talk/`, and what a hook tells in Rust.
 */

failOnConsoleNoise();

const talk = (page: Page) => page.getByTestId("work-talk");
const scroller = (page: Page) => page.getByTestId("talk-scroller");
const seat = (page: Page) => page.getByTestId("talk-seat");
const terminal = (page: Page) => page.getByTestId("work-agent").locator("textarea.xterm-helper-textarea");
const calls = async (page: Page, command: string) => (await bridgeCalls(page)).invoked.filter((each) => each.command === command).length;
const fromEnd = (page: Page) => scroller(page).evaluate((box) => Math.round(box.scrollHeight - box.clientHeight - box.scrollTop));
const stood = (page: Page) => page.waitForTimeout(600); // measurement window: a card takes no press before that time
const line = (id: string, body: TalkLine["body"], turn = "two"): TalkLine => ({ id, turn, saidAt: new Date().toISOString(), body });

test("shows what was said and done, opens a step to its output, and folds the step that ends", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await expect(seat(page)).toContainText(PICTURES);
  await expect(page.getByTestId("talk-person").last()).toHaveText(SAID.en.second);
  const commands = page.getByTestId("talk-steps").and(page.locator("[data-act=ran]"));
  await expect(commands.nth(2)).toContainText("Ran 6 commands");
  await expect(commands.nth(2)).toContainText("1 failed");
  const top = (await commands.nth(2).boundingBox())!.y;
  await commands.nth(2).getByRole("button").first().click();
  await commands.nth(2).getByRole("button", { name: /^Ran, pnpm exec vitest run src\/mail, failed$/ }).click();
  await expect(page.getByTestId("talk-output")).toContainText("expected 'NaN' to be '55,000'");
  await expect(page.getByTestId("talk-output-kept")).toHaveText("Only the last 14 lines are kept.");
  expect((await commands.nth(2).boundingBox())!.y, "a pressed row stays where it is").toBeCloseTo(top, 0);

  await expect(commands.last()).toContainText("Ran 2 commands");
  const at = new Date().toISOString();
  await tell({ kind: "step-became", id: "live", state: "done", startedAt: at, endedAt: at, returned: "nothing" });
  await expect(seat(page)).toHaveText("Working");
  await expect(commands.last()).toContainText("Ran 1 command");
  await expect(page.getByTestId("talk-output"), "an opened row stays open").toBeVisible();
});

test("turns to the terminal and back by its key and its switch, sends nothing and moves nothing", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en") });
  await expect(talk(page)).toBeVisible();
  await expect(scroller(page)).toBeFocused();
  const resizes = await calls(page, "terminal_resize");
  await scroller(page).hover();
  await page.mouse.wheel(0, -200);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  const place = await scroller(page).evaluate((box) => box.scrollTop);
  await page.keyboard.press("Meta+j");
  await expect(talk(page)).toBeHidden();
  await expect(terminal(page)).toBeFocused();
  await page.keyboard.press("Meta+j");
  await expect(talk(page)).toBeVisible();
  await expect(scroller(page)).toBeFocused();
  expect(await scroller(page).evaluate((box) => box.scrollTop)).toBe(place);
  await page.getByTestId("talk-switch-terminal").click();
  await expect(terminal(page)).toBeFocused();
  expect([await calls(page, "terminal_write"), await calls(page, "terminal_resize")]).toEqual([0, resizes]);

  // The choice is of this terminal: another task still opens on its own, and this one comes back as it was left.
  await page.getByTestId("work-row").first().getByRole("button").first().click();
  await expect(page.getByTestId("work-task")).not.toHaveAttribute("data-task", "fix-free-shipping");
  await page.getByTestId("work-row").filter({ hasText: SAID.en.name }).getByRole("button").first().click();
  await expect(page.getByTestId("talk-switch-terminal")).toBeChecked();
  await expect(talk(page)).toBeHidden();
});

test("answers a question from the conversation, and the next one from the terminal", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  const ask = askOf("command");
  await tell({ kind: "asked", ask: openAskOf(ask) }, { kind: "stands", stands: "asks" });
  await askNow(page, ask);
  const card = talk(page).getByTestId("work-ask");
  await expect(card.getByTestId("work-ask-text")).toContainText(PICTURES);
  await expect(seat(page)).toHaveCount(0);
  await stood(page);
  await card.getByTestId("work-ask-allow").click();
  await tell({ kind: "ask-over", id: ask.id }, { kind: "stands", stands: "works" });
  await expect(card).toHaveCount(0);
  await expect(seat(page)).toContainText(PICTURES);
  await expect(scroller(page), "the keyboard goes back to the conversation").toBeFocused();

  await page.keyboard.press("Meta+j");
  const next = askOf("choice");
  await askNow(page, next);
  await expect(page.getByTestId("work-ask")).toHaveCount(1);
  await page.getByTestId("work-ask").getByRole("radio").first().check();
  await stood(page);
  await page.getByTestId("work-ask-send").click();
  await expect.poll(async () => (await bridgeCalls(page)).answers.map(({ answer }) => answer.kind)).toEqual(["allow-once", "choose"]);
  expect(await calls(page, "terminal_write")).toBe(0);
});

test("follows new text at the end and leaves a reader above where they are", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
  await tell({ kind: "added", before: null, line: line("w8", { kind: "words", text: "", heard: { kind: "growing" } }) });
  for (let count = 0; count < 12; count += 1) await tell({ kind: "grew", id: "w8", text: `Line ${count + 1} of the answer.\n\n` });
  await expect(talk(page)).toContainText("Line 12 of the answer.");
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);

  await scroller(page).hover();
  await page.mouse.wheel(0, -500);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  const before = await scroller(page).evaluate((box) => box.scrollTop);
  await tell({ kind: "grew", id: "w8", text: "More below.\n\nAnd more." });
  await expect(talk(page)).toContainText("And more.");
  expect(await scroller(page).evaluate((box) => box.scrollTop)).toBe(before);
  await page.getByTestId("talk-jump").click();
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
});

test("loads earlier parts above without moving what is read, and says where there are no more", async ({ page }) => {
  const now = { ...shopTalk("en"), earlier: 30 };
  const older = Array.from({ length: 30 }, (_, index) => line(`old${index}`, index === 0 ? person("The first request") : words(`Earlier ${index}.`), "zero"));
  await openTalk(page, { talk: { ...now, hasUnheardPast: true }, before: { p1: { lines: older, turns: [], earlier: 0 } } });
  const first = page.getByTestId("talk-person").filter({ hasText: SAID.en.first });
  await scroller(page).evaluate((box) => box.scrollTo(0, 200));
  const y = (await first.boundingBox())!.y;
  await expect(page.getByTestId("talk-words").filter({ hasText: "Earlier 7." })).toHaveCount(1);
  expect((await first.boundingBox())!.y).toBeCloseTo(y, 0);
  await expect(page.getByTestId("talk-earlier")).toHaveText("The earlier conversation is not here. Look in the terminal.");
});

test("keeps the words of the turn in view on top, and a press goes to them", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en"), width: 1040, height: 440 });
  await expect(page.getByTestId("talk-pinned")).toHaveText(SAID.en.second);
  await page.getByTestId("talk-pinned").click();
  await expect(page.getByTestId("talk-pinned")).toHaveCount(0);
  await expect(page.getByTestId("talk-person").last()).toBeInViewport({ ratio: 1 });
});

test("shows what happened while the person was on another screen", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now, height: 420 });
  const tell = teller(page, now);
  await expect(seat(page)).toContainText(PICTURES);
  await page.getByTestId("app-nav-rail").getByRole("link", { name: "Wiki" }).click();
  await expect(talk(page)).toHaveCount(0);
  const end = answeredTalk("en");
  await tell(
    { kind: "step-became", id: "live", state: "stopped", startedAt: null, endedAt: null, returned: "nothing" },
    { kind: "added", before: null, line: { ...end.lines.at(-1)!, body: words(Array(3).fill(SAID.en.done).join("\n\n")) } },
    { kind: "turned", turn: end.turns[1]! },
    { kind: "stands", stands: "answered" },
  );
  await page.goBack();
  await expect(seat(page)).toContainText("Finished at");
  await expect(seat(page)).toContainText("3 files this time");
  const answer = page.getByTestId("talk-words").last();
  const [box, view] = [(await answer.boundingBox())!, (await scroller(page).boundingBox())!];
  expect(box.height, "an answer longer than the view").toBeGreaterThan(view.height);
  await expect.poll(async () => Math.round((await answer.boundingBox())!.y - view.y), { message: "is read from its first line, under the words it answers" }).toBe(44);
  await expect(page.getByTestId("talk-pinned")).toHaveText(SAID.en.second);
});

test("leaves the terminal in front where no conversation is heard", async ({ page }) => {
  const silent = { ...shopTalk("en"), hears: "not-yet" as const, stands: "no-turn" as const, lines: [], turns: [] };
  await openTalk(page, { talk: silent });
  await expect(page.getByTestId("talk-off")).toHaveText("This conversation shows only in the terminal.");
  await expect(page.getByTestId("talk-switch")).toHaveCount(0);
  await expect(talk(page)).toBeHidden();
  await teller(page, silent)({ kind: "heard", hears: "yes", lastHeardAt: new Date().toISOString() }, { kind: "added", before: null, line: line("p9", person("Go on"), "nine") });
  await expect(page.getByTestId("talk-off")).toHaveCount(0);
  await expect(talk(page)).toContainText("Go on");
});

test("keeps 36 letters' width for the middle at twice the text size", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en") });
  await page.addStyleTag({ content: "html{font-size:32px!important}" });
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await expect.poll(async () => (await page.getByTestId("work-agent").boundingBox())!.width).toBeGreaterThanOrEqual(36 * 32);
});


test("brings a reader back to the end when the person writes again, and not for an earlier part", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now, height: 700 });
  const tell = teller(page, now);
  await scroller(page).hover();
  await page.mouse.wheel(0, -400);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  await tell({ kind: "added", before: null, line: line("p3", person("One more thing: the sample mail."), "three") });
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
  await tell({ kind: "added", before: null, line: line("w9", words(Array(6).fill(SAID.en.pictures).join("\n\n")), "three") });
  await expect.poll(() => fromEnd(page), { message: "its answer is followed" }).toBeLessThanOrEqual(1);

  await page.mouse.wheel(0, -400);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  await page.keyboard.press("Meta+j");
  await tell({ kind: "added", before: null, line: line("p4", person("And the footer."), "four") });
  await page.keyboard.press("Meta+j");
  await expect.poll(() => fromEnd(page), { message: "written in the terminal, over which the conversation was away" }).toBeLessThanOrEqual(1);
});

test("shows the terminal where a program ended before a word", async ({ page }) => {
  const nothing = { ...shopTalk("en"), hears: "not-yet" as const, stands: "no-turn" as const, lines: [], turns: [] };
  await openTalk(page, { talk: nothing });
  await teller(page, nothing)({ kind: "stands", stands: "ended" }, { kind: "heard", hears: "yes", lastHeardAt: new Date().toISOString() });
  await expect(page.getByTestId("talk-off")).toHaveCount(0);
  await expect(talk(page)).toBeHidden();
  await expect(page.getByTestId("talk-switch")).toHaveCount(0);
  await expect(page.getByTestId("work-agent").locator(".xterm-screen")).toBeVisible();
});

test("keeps a plan the person agreed to, to be read again", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const at = new Date().toISOString();
  await teller(page, now)(
    { kind: "added", before: null, line: line("plan-step", stepBody(step("ExitPlanMode", "other", ""), "done", at, at)) },
    { kind: "added", before: null, line: line("plan-ask", { kind: "answer", step: "plan-step", helper: null, asked: { kind: "plan", plan: "# Move the rule\n\n1. Read `src/total.mjs`" }, answer: { kind: "allowed", by: "person" } }) },
  );
  const plan = page.getByTestId("talk-plan");
  await expect(plan).toContainText("Going ahead with the plan");
  await expect(talk(page)).not.toContainText("ExitPlanMode");
  await plan.getByRole("button").click();
  await expect(page.getByTestId("talk-plan-text")).toContainText("Read src/total.mjs");
});

test("counts an agent as begun once its conversation or its question is heard, whatever its own list says", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en"), more: { sessions: [] } });
  const rows = page.getByTestId("work-row");
  await expect(rows.filter({ hasText: SAID.en.name })).toContainText("Running");
  const other = rows.filter({ hasText: FIVE[0]!.name });
  await expect(other).toContainText(/Starting|Look at its terminal/);
  await askNow(page, { ...askOf("command"), id: "of-another", task: "of-another", terminal: `terminal-${FIVE[0]!.pid}` });
  await expect(other).toContainText("Running");
});

test("tells one state in the open task's row and at the foot of its conversation, and leaves the row in its place", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  const rows = page.getByTestId("work-row");
  const names = () => rows.evaluateAll((each) => each.map((row) => row.getAttribute("data-glide")));
  const row = rows.filter({ hasText: SAID.en.name });
  const order = await names();
  await expect(row.locator("[data-glyph]")).toHaveAttribute("data-glyph", "works");

  await tell({ kind: "asked", ask: openAskOf(askOf("choice"), { answerable: "elsewhere" }) }, { kind: "stands", stands: "asks-elsewhere" });
  await expect(row.locator("[data-glyph]")).toHaveAttribute("data-glyph", "waits");
  await expect(row.getByTestId("work-task-state")).toHaveText(/choose|questions/);

  const end = answeredTalk("en");
  await tell({ kind: "ask-over", id: askOf("choice").id }, { kind: "turned", turn: end.turns[1]! }, { kind: "stands", stands: "answered" });
  await expect(seat(page)).toContainText("Finished at");
  await expect(row.locator("[data-glyph]")).toHaveAttribute("data-glyph", "done");
  await expect(row.getByTestId("work-task-state")).toHaveText("finished 1 min ago");
  expect(await names()).toEqual(order);
});

test("fades the words under the way back to the end, and shows code in the ink of the prose", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en") });
  const mask = () => scroller(page).evaluate((box) => getComputedStyle(box).maskImage);
  expect(await mask()).toBe("none");
  await scroller(page).hover();
  await page.mouse.wheel(0, -500);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  expect(await mask()).toContain("linear-gradient");
  const ink = (of: string) => talk(page).locator(of).first().evaluate((each) => getComputedStyle(each).color);
  expect(await ink("pre code")).toBe(await ink("[data-testid=talk-words] p"));
});
