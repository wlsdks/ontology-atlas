import { expect, test, type Page } from "@playwright/test";

import type { TalkLine } from "../../src/shared/contract/task-asks";

import { askOf, tapOnFocus } from "./work-asks-fixture";
import { AGENT_TERMINAL, answeredTalk, openAskOf, openTalk, person, PICTURES, SAID, shopTalk, step, stepBody, teller, words } from "./work-talk-fixture";
import { FIVE } from "./monitor-sessions-fixture";
import { TURN_CONVERSATION } from "./system-keys";
import { askNow, bridgeCalls, failOnConsoleNoise, notDone, standsNow, talkEnds } from "./work-status-bridge";

/**
 * A task's conversation over its agent's terminal, with the app's answers stubbed: what stands where, what a turn to the
 * terminal and back leaves as it was, and where the page stands as text comes. What each line says is decided and proven
 * in `model/talk/`, and what a hook tells in Rust.
 */

failOnConsoleNoise();

const talk = (page: Page) => page.getByTestId("work-talk");
const scroller = (page: Page) => page.getByTestId("talk-scroller");
const box = (page: Page) => page.getByTestId("talk-box-text");
const seat = (page: Page) => page.getByTestId("talk-seat");
/** The work of the newest turn in one line, and behind it each thing that was done. */
const work = (page: Page) => page.getByTestId("talk-line").last();
const foot = (page: Page) => page.getByTestId("talk-answer-foot").last();
const terminal = (page: Page) => page.getByTestId("work-agent").locator("textarea.xterm-helper-textarea");
const calls = async (page: Page, command: string) => (await bridgeCalls(page)).invoked.filter((each) => each.command === command).length;
const fromEnd = (page: Page) => scroller(page).evaluate((box) => Math.round(box.scrollHeight - box.clientHeight - box.scrollTop));
const stood = (page: Page) => page.waitForTimeout(600); // measurement window: a card takes no press before that time
const line = (id: string, body: TalkLine["body"], turn = "two"): TalkLine => ({ id, turn, saidAt: new Date().toISOString(), body });

test("shows what was said and done, opens the work to what the terminal showed, and folds the row that ends", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await expect(seat(page)).toContainText(PICTURES);
  await expect(page.getByTestId("talk-steps"), "the way there stands behind its line").toHaveCount(0);
  await work(page).click();
  await expect(page.getByTestId("talk-words").last(), "the newest words stay under it").toHaveText(SAID.en.pictures);
  await expect(page.getByTestId("talk-person").last()).toHaveText(SAID.en.second);
  const row = page.getByTestId("talk-steps").filter({ hasText: "1 failed, then passed" });
  const head = row.getByRole("button").first();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  const top = (await head.boundingBox())!.y;
  await head.click();
  await expect(row.getByTestId("talk-step").filter({ hasText: "failed" })).toContainText("pnpm exec vitest run src/mail");
  expect((await head.boundingBox())!.y, "a pressed row stays where it is").toBeCloseTo(top, 0);
  const failed = row.getByTestId("talk-step").filter({ hasText: "failed" });
  await expect(row.getByTestId("talk-step").last(), "and what went through later").toContainText("passed");
  await expect(failed.getByTestId("talk-output"), "a failure that is over does not open by itself").toHaveCount(0);
  await failed.getByRole("button").click();
  await expect(failed.getByTestId("talk-output")).toContainText("expected 'NaN' to be '55,000'");
  await expect(failed.getByTestId("talk-output-kept")).toHaveText("Only the last 14 lines are kept.");

  const at = new Date().toISOString();
  await tell({ kind: "step-became", id: "live", state: "done", startedAt: at, endedAt: at, returned: "nothing" }, { kind: "added", before: null, line: line("w8", words("The pictures are new. I will look at them.")) });
  await expect(page.getByTestId("talk-words").last()).toHaveText("The pictures are new. I will look at them.");
  await expect(page.getByTestId("talk-steps").filter({ hasText: SAID.en.pictures }).getByRole("button").first(), "one that is over folds").toHaveAttribute("aria-expanded", "false");
  await expect(head, "one the person opened stays open").toHaveAttribute("aria-expanded", "true");
});

test("turns to the terminal and back by its key and its switch, sends nothing and moves nothing", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en"), height: 600 });
  await expect(talk(page)).toBeVisible();
  await expect(box(page)).toBeFocused();
  const resizes = await calls(page, "terminal_resize");
  await scroller(page).hover();
  await page.mouse.wheel(0, -200);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  const place = await scroller(page).evaluate((box) => box.scrollTop);
  await page.keyboard.press(TURN_CONVERSATION);
  await expect(talk(page)).toBeHidden();
  await expect(terminal(page)).toBeFocused();
  await page.keyboard.press(TURN_CONVERSATION);
  await expect(talk(page)).toBeVisible();
  await expect(box(page)).toBeFocused();
  expect(await scroller(page).evaluate((box) => box.scrollTop)).toBe(place);
  await page.getByTestId("talk-switch-terminal").click();
  await expect(terminal(page)).toBeFocused();
  expect([await calls(page, "terminal_write"), await calls(page, "terminal_resize")]).toEqual([0, resizes]);

  // The choice is of this terminal: another task still opens on its own terminal, and this one comes back as it was left.
  await page.getByTestId("talk-switch-talk").click();
  await page.getByTestId("work-row").first().getByRole("button").first().click();
  await expect(page.getByTestId("work-task")).not.toHaveAttribute("data-task", "fix-free-shipping");
  await page.getByTestId("work-row").filter({ hasText: SAID.en.name }).getByRole("button").first().click();
  await expect(page.getByTestId("talk-switch-talk")).toBeChecked();
  await expect(talk(page)).toBeVisible();
});

test("masks an answer again that was shown as it was written, once the terminal stood in its place", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  await teller(page, now)({ kind: "added", before: null, line: line("w9", { kind: "words", text: "TOKEN=abc123", shown: "TOKEN=••••", told: null, heard: { kind: "whole" } }) });
  const answer = page.getByTestId("talk-words").last();
  await expect(answer).toContainText("TOKEN=••••");
  await answer.getByRole("button", { name: "Show original" }).click();
  await expect(answer).toContainText("TOKEN=abc123");
  await page.keyboard.press(TURN_CONVERSATION);
  await expect(talk(page)).toBeHidden();
  await page.keyboard.press(TURN_CONVERSATION);
  await expect(answer).toContainText("TOKEN=••••");
  await expect(answer).not.toContainText("abc123");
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
  await expect(work(page), "the line says that it waits").toContainText("Waiting for you");
  await stood(page);
  await card.getByTestId("work-ask-allow").click();
  await tell({ kind: "ask-over", id: ask.id }, { kind: "stands", stands: "works" });
  await expect(card).toHaveCount(0);
  await expect(seat(page)).toContainText(PICTURES);
  await expect(box(page), "the keyboard goes back to the box").toBeFocused();

  await page.keyboard.press(TURN_CONVERSATION);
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
  await tell({ kind: "added", before: null, line: line("w8", { kind: "words", text: "", shown: null, told: null, heard: { kind: "growing" } }) });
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
  await expect(page.getByText("Earlier 7.")).toHaveCount(1);
  expect((await first.boundingBox())!.y).toBeCloseTo(y, 0);
  await expect(page.getByTestId("talk-earlier")).toHaveText("The earlier conversation is not here. Look in the terminal.");
});

test("keeps the words of the turn in view on top, and a press goes to them", async ({ page }) => {
  await openTalk(page, { talk: answeredTalk("en"), width: 1040, height: 440 });
  await scroller(page).hover();
  await page.mouse.wheel(0, 2_000);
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
  await expect(foot(page)).toContainText("Finished at");
  const answer = page.getByTestId("talk-words").last();
  const [box, view] = [(await answer.boundingBox())!, (await scroller(page).boundingBox())!];
  expect(box.height, "an answer longer than the view").toBeGreaterThan(view.height);
  await expect.poll(async () => Math.round((await page.getByTestId("talk-person").last().boundingBox())!.y - view.y), { message: "is read from what was asked" }).toBe(12);
  await expect(page.getByTestId("talk-pinned")).toHaveCount(0);
});

test("leaves the terminal in front where no conversation is heard", async ({ page }) => {
  const silent = { ...shopTalk("en"), hears: "not-yet" as const, stands: "no-turn" as const, lines: [], turns: [] };
  await openTalk(page, { talk: silent });
  await expect(page.getByTestId("talk-off")).toHaveText("This conversation shows only in the terminal.");
  await expect(page.getByTestId("talk-switch")).toHaveCount(0);
  await expect(talk(page)).toBeHidden();
  await teller(page, silent)({ kind: "heard", hears: "yes", lastHeardAt: new Date().toISOString() }, { kind: "added", before: null, line: line("p9", person("Go on"), "nine") });
  await expect(page.getByTestId("talk-off")).toHaveCount(0);
  await expect(page.getByTestId("talk-switch-terminal"), "a conversation heard later takes no place by itself").toBeChecked();
  await page.getByTestId("talk-switch-talk").click();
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
  await openTalk(page, { talk: now, height: 560 });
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
  await page.keyboard.press(TURN_CONVERSATION);
  await tell({ kind: "added", before: null, line: line("p4", person("And the footer."), "four") });
  await page.keyboard.press(TURN_CONVERSATION);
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
    { kind: "added", before: null, line: line("plan-ask", { kind: "answer", step: "plan-step", helper: null, asked: { kind: "plan", plan: "# Move the rule\n\n1. Read `src/total.mjs`" }, answer: { kind: "allowed" } }) },
  );
  await expect(work(page)).toHaveAccessibleName(/Plan allowed/);
  await work(page).click();
  const plan = page.getByTestId("talk-plan");
  await expect(plan).toContainText("Go ahead");
  await expect(talk(page)).not.toContainText("ExitPlanMode");
  await plan.getByRole("button").click();
  await expect(page.getByTestId("talk-plan-text")).toContainText("Read src/total.mjs");
});

test("counts an agent as begun once its conversation or its question is heard, whatever its own list says", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en"), more: { sessions: [] } });
  const rows = page.getByTestId("work-row");
  await expect(rows.filter({ hasText: SAID.en.name })).toContainText("Working");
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
  await expect(foot(page)).toContainText("Finished at");
  await expect(row.locator("[data-glyph]"), "what it left waits for a hand").toHaveAttribute("data-glyph", "left");
  await expect(row).toContainText("42 files to commit");
  expect(await names()).toEqual(order);
});

test("fades the words under the way back to the end, and shows code in the ink of the prose", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en"), height: 600 });
  const mask = () => scroller(page).evaluate((box) => getComputedStyle(box).maskImage);
  expect(await mask()).toBe("none");
  await scroller(page).hover();
  await page.mouse.wheel(0, -500);
  await expect(page.getByTestId("talk-jump")).toBeVisible();
  expect(await mask()).toContain("linear-gradient");
  await page.getByTestId("talk-line").first().click();
  const ink = (of: string) => talk(page).locator(of).first().evaluate((each) => getComputedStyle(each).color);
  expect(await ink("pre code")).toBe(await ink("[data-testid=talk-words] p"));
});

const underWay = (page: Page) => page.getByTestId("talk-under-way");
const notice = (page: Page) => page.getByTestId("talk-box-notice");
const sent = async (page: Page) => (await bridgeCalls(page)).sends;

test("sends what is written in the box, shows it until it is said back, and queues the next one", async ({ page }) => {
  const now = answeredTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await expect(box(page)).toBeFocused();
  await expect(page.getByTestId("talk-open-terminal"), "the next message goes into the box").toHaveCount(0);
  await page.keyboard.type("Take the pictures again.");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("In WebKit.");
  await expect(foot(page)).toContainText("Finished at");
  await page.getByTestId("talk-box-send").click();
  await expect(box(page)).toHaveValue("");
  await expect(box(page), "the next words go on in the box").toBeFocused();
  await expect(underWay(page)).toContainText("Take the pictures again.\nIn WebKit.");
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
  const [message] = await sent(page);
  expect(message).toMatchObject({ terminal: AGENT_TERMINAL, text: "Take the pictures again.\nIn WebKit." });

  await tell({ kind: "sending", message: { id: message!.id, text: message!.text, state: { kind: "entered" } } });
  await expect(underWay(page)).toHaveCount(1);
  await tell(
    { kind: "sending-became", state: { kind: "sent" } },
    { kind: "added", before: null, line: { ...line("p3", { kind: "person", text: message!.text, added: null, written: "here" }), turn: "three" } },
    { kind: "turned", turn: { ...now.turns[0]!, id: "three", startedAt: new Date().toISOString(), endedAt: null, ended: null } },
    { kind: "stands", stands: "works" },
  );
  await expect(underWay(page)).toHaveCount(0);
  await expect(page.getByTestId("talk-person").last()).toHaveText("Take the pictures again.\nIn WebKit.");
  await expect(page.getByTestId("work-row").filter({ hasText: SAID.en.name }).getByTestId("work-task-state")).toHaveText("Working");

  const placed = async () => Promise.all(["talk-box-stop", "talk-box-send"].map(async (id) => (await page.getByTestId(id).boundingBox())!.x));
  const before = await placed();
  await box(page).fill("And the footer.");
  expect(await placed()).toEqual(before);
  await page.getByTestId("talk-box-send").dblclick();
  expect(await placed()).toEqual(before);
  expect((await bridgeCalls(page)).stops, "the second click is not for Stop").toEqual([]);
  await expect(underWay(page)).toContainText("Queued");
  const next = (await sent(page))[1]!;
  await tell(
    { kind: "sending", message: { ...next, state: { kind: "sent" } } },
    { kind: "added", before: null, line: { ...line("p4", { kind: "person", text: next.text, added: null, written: "here" }), turn: null } },
  );
  await expect(underWay(page)).toHaveCount(0);
  await expect(page.locator("[data-talk-group=p4]")).toContainText("Queued");
  expect(await calls(page, "terminal_write"), "only Rust types").toBe(0);
});

test("stops the turn from the box, and neither stops nor sends over a question", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await box(page).press("Escape");
  await tell({ kind: "stopping", stopping: "asked" });
  await expect(page.getByTestId("talk-box-stop")).toHaveText("Stopping");
  await expect(page.getByTestId("talk-box-stop")).toBeDisabled();
  await tell({ kind: "stopping", stopping: "not-told" });
  await expect(notice(page)).toHaveText("This may not have stopped. Look at the terminal.");
  await page.getByTestId("talk-box-stop").click();
  await expect.poll(async () => (await bridgeCalls(page)).stops).toEqual([AGENT_TERMINAL, AGENT_TERMINAL]);
  await tell({ kind: "stopping", stopping: null });

  await box(page).fill("And the footer.");
  const ask = askOf("command");
  await tell({ kind: "asked", ask: openAskOf(ask) }, { kind: "stands", stands: "asks" });
  await askNow(page, ask);
  const card = talk(page).getByTestId("work-ask");
  await expect(card).toBeVisible();
  const [over, under] = [(await card.boundingBox())!, (await page.getByTestId("talk-box").boundingBox())!];
  expect(over.y + over.height, "the question stands over the box").toBeLessThanOrEqual(under.y);
  await box(page).press("Enter");
  await box(page).press("Escape");
  await expect(page.getByTestId("talk-box-send")).toBeDisabled();
  await expect(notice(page)).toHaveText("Not sent. Answer Claude Code's question first.");
  await expect(box(page)).toHaveValue("And the footer.");
  expect([(await sent(page)).length, (await bridgeCalls(page)).stops.length]).toEqual([0, 2]);
});

test("gives words back that never left the page, and none that may have arrived", async ({ page }) => {
  const now = answeredTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await talkEnds(page, { send: notDone("talk-send-half-typed") });
  await box(page).fill("Fix the mail.");
  await box(page).press("Enter");
  await expect(notice(page)).toHaveText("Not sent. You have unsent text in the terminal. Send or clear it first.");
  await expect(box(page)).toHaveValue("Fix the mail.");
  await page.getByTestId("talk-box-open-terminal").click();
  await expect(terminal(page)).toBeFocused();
  await page.keyboard.press(TURN_CONVERSATION);
  await expect(notice(page), "the terminal was looked at").toHaveCount(0);

  await talkEnds(page, { send: { kind: "done", did: { kind: "not-entered", why: "person-typed" } } });
  await box(page).press("Enter");
  await expect(underWay(page)).toContainText("Atlas did not send this, because you typed in the terminal meanwhile.");
  await expect(box(page)).toHaveValue("");
  const [, message] = await sent(page);
  await tell({ kind: "sending", message: { ...message!, state: { kind: "not-entered", why: "person-typed" } } });
  await box(page).fill("Written since.");
  await tell({ kind: "sending", message: null });
  await expect(underWay(page), "it may have been entered in the terminal").toContainText("This may not have arrived.");
  await expect(box(page)).toHaveValue("Written since.");

  await talkEnds(page, { send: { kind: "done", did: { kind: "entered" } } });
  await box(page).press("Enter");
  const third = (await sent(page))[2]!;
  await tell({ kind: "sending", message: { ...third, state: { kind: "not-told" } } });
  await expect(underWay(page)).toContainText(/Written since\.This may not have arrived\. Look at the terminal before sending again\./);
  await expect(box(page)).toHaveValue("");
});

for (const { kind, text } of [{ kind: "command-entered", text: "/model" }, { kind: "typed-only", text: "!ls" }] as const) {
  test(`shows the terminal for ${text}, which is ${kind}`, async ({ page }) => {
    await openTalk(page, { talk: answeredTalk("en") });
    await talkEnds(page, { send: { kind: "done", did: { kind } } });
    await box(page).fill(text);
    await box(page).press("Enter");
    await expect(talk(page)).toBeHidden();
    await expect(terminal(page)).toBeFocused();
    await page.keyboard.press(TURN_CONVERSATION);
    await expect(box(page)).toHaveValue("");
    await expect(underWay(page)).toHaveCount(0);
  });

  test(`gives the Enter that sent ${text} to nothing in the terminal, and the next one to it`, async ({ page }) => {
    await openTalk(page, { talk: answeredTalk("en") });
    await talkEnds(page, { send: { kind: "done", did: { kind } } });
    await box(page).fill(text);
    await tapOnFocus(terminal(page), { Enter: 13 });
    await page.keyboard.down("Enter");
    await expect(terminal(page)).toBeFocused();
    await stood(page);
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    expect(await calls(page, "terminal_write"), "a second tap and a held key").toBe(0);
    await page.keyboard.press("Enter");
    await expect.poll(() => calls(page, "terminal_write")).toBe(1);
    await page.keyboard.press(TURN_CONVERSATION);
    await expect(box(page)).toBeFocused();
    await page.keyboard.press(TURN_CONVERSATION);
    await expect(terminal(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => calls(page, "terminal_write"), "whoever turned to it means it at once").toBe(2);
  });
}

test("sends no draft and stops no turn by a second tap of the key that answered", async ({ page }) => {
  const now = shopTalk("en");
  await openTalk(page, { talk: now });
  const tell = teller(page, now);
  await box(page).fill("And the footer.");
  const ask = askOf("command");
  await askNow(page, ask);
  await stood(page);
  const reason = talk(page).getByTestId("work-ask-reason");
  await reason.fill("Use Chromium");
  await tapOnFocus(box(page), { Enter: 13, Escape: 27 });
  await reason.press("Enter");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(" Now.");
  await stood(page);
  expect([(await sent(page)).length, (await bridgeCalls(page)).stops.length]).toEqual([0, 0]);
  await expect(box(page)).toHaveValue("And the footer. Now.");
  await tell({ kind: "stands", stands: "works" });
  await box(page).press("Enter");
  await expect.poll(async () => (await sent(page)).length).toBe(1);
  await box(page).press("Escape");
  await expect.poll(async () => (await bridgeCalls(page)).stops.length).toBe(1);
});

test("keeps a draft with its task through another task, another screen and the terminal", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en") });
  const back = async () => page.getByTestId("work-row").filter({ hasText: SAID.en.name }).getByRole("button").first().click();
  await box(page).fill("Half a thought");
  await page.keyboard.press(TURN_CONVERSATION);
  await page.keyboard.press(TURN_CONVERSATION);
  await expect(box(page)).toHaveValue("Half a thought");
  await page.getByTestId("work-row").first().getByRole("button").first().click();
  await expect(box(page)).toHaveCount(0);
  await back();
  await expect(box(page)).toHaveValue("Half a thought");
  await page.getByTestId("app-nav-rail").getByRole("link", { name: "Wiki" }).click();
  await expect(box(page)).toHaveCount(0);
  await page.goBack();
  await expect(box(page)).toHaveValue("Half a thought");
  const kept = () => page.evaluate(() => Object.entries({ ...localStorage, ...sessionStorage }).filter(([, value]) => String(value).includes("Half a thought")).map(([key]) => key));
  expect(await kept(), "under its task alone").toEqual([expect.stringMatching(/^unsent-words:talk-box:/)]);
  await box(page).fill("");
  await expect.poll(kept, "and not once it is cleared").toEqual([]);
});

test("tells in the row of a task that is not open how its agent stands, and leaves one never heard to the list", async ({ page }) => {
  await openTalk(page, { talk: shopTalk("en") });
  const other = page.getByTestId("work-row").filter({ hasText: FIVE[0]!.name });
  const of = { task: "other", terminal: `terminal-${FIVE[0]!.pid}` };
  await standsNow(page, { ...of, hears: "not-yet", stands: "answered", turnEndedAt: new Date().toISOString() });
  await expect(other.locator("[data-glyph]")).toHaveAttribute("data-glyph", "works");
  await standsNow(page, { ...of, hears: "yes", stands: "answered", turnEndedAt: new Date(Date.now() - 120_000).toISOString() });
  await expect(other.locator("[data-glyph]"), "what it left waits for a hand").toHaveAttribute("data-glyph", "left");
  await expect(other).toContainText("108 files to commit");
  await standsNow(page, { ...of, hears: "yes", stands: "asks-elsewhere", turnEndedAt: null });
  await expect(other.locator("[data-glyph]")).toHaveAttribute("data-glyph", "waits");
});

test("a task stopped by an ended sign-in begins a new one with one press under its terminal", async ({ page }) => {
  const talk = answeredTalk("en");
  const failed = { ...talk, stands: "failed" as const, turns: [talk.turns[0]!, { ...talk.turns[1]!, ended: { kind: "failed" as const, by: "sign-in" as const } }] };
  await openTalk(page, { talk: failed });
  const strip = page.getByTestId("work-sign-in");
  await expect(strip, "the conversation says it in its own place").toHaveCount(0);
  await page.getByTestId("talk-switch-terminal").click();
  await expect(strip).toContainText("is no longer signed in");
  await talkEnds(page, { send: { kind: "done", did: { kind: "command-entered" } } });
  await strip.getByTestId("work-sign-in-again").click();
  await expect(strip).toContainText("Choose how to sign in, in the terminal");
  await expect(page.getByTestId("work-agent").locator("textarea.xterm-helper-textarea")).toBeFocused();
  expect((await bridgeCalls(page)).sends.map(({ terminal, text }) => ({ terminal, text }))).toEqual([{ terminal: AGENT_TERMINAL, text: "/login" }]);
  await teller(page, failed)({ kind: "stands", stands: "works" });
  await expect(strip).toHaveCount(0);
});
