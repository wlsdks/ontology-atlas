import { expect, test, type Page } from "@playwright/test";

import type { TalkTurn } from "../../src/shared/contract/task-asks";
import type { AccountRow, UsageFigures } from "../../src/shared/lib/agent-accounts/agent-accounts-link";
import { bridgeCalls } from "./work-status-bridge";
import { AGENT_TERMINAL, answeredTalk, openTalk, type TalkLocale } from "./work-talk-fixture";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (ms: number) => new Date(ms).toISOString();

const account = (lastTold: UsageFigures | null): AccountRow => ({
  id: "computer", name: null, folder: null, address: null, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks: true, usedIn: [], usage: { is: "afterAnswer" }, lastTold,
});

/** Its last turn met the limit `hitMinutesAgo`, and the full window resets `resetsInMs` from now; `null` where the account told none. */
async function openAtLimit(page: Page, { hitMinutesAgo, resetsInMs, isWeekly = false, isAgain = false, locale = "ko" }: { hitMinutesAgo: number; resetsInMs: number | null; isWeekly?: boolean; isAgain?: boolean; locale?: TalkLocale }) {
  const now = Date.now();
  const talk = answeredTalk(locale, now);
  const met = (turn: TalkTurn, endedAt: number): TalkTurn => ({ ...turn, endedAt: at(endedAt), ended: { kind: "failed", by: "rate-limit" } });
  const [first, last] = [talk.turns[0]!, talk.turns[1]!];
  const full = { percent: 100, resetsAt: now + (resetsInMs ?? 0) };
  const other = { percent: 40, resetsAt: now + 3 * DAY };
  const told = resetsInMs === null ? null : { fiveHour: isWeekly ? { percent: 30, resetsAt: now + 60 * MINUTE } : full, weekly: isWeekly ? full : other, readAt: now - hitMinutesAgo * MINUTE };
  return openTalk(page, {
    talk: { ...talk, lines: talk.lines.slice(0, -1), turns: [isAgain ? met(first, now - 400 * MINUTE) : first, met(last, now - hitMinutesAgo * MINUTE)], stands: "failed" },
    locale, width: 1728, height: 1085, more: { accounts: [account(told)] },
  });
}

const seat = (page: Page) => page.getByTestId("talk-limit");
const row = (page: Page) => page.getByTestId("work-row").filter({ has: page.locator('[aria-current="true"]') }).getByTestId("work-task-state");

test("a task at the limit rests, and says when it resets", async ({ page }, testInfo) => {
  await openAtLimit(page, { hitMinutesAgo: 126, resetsInMs: 174 * MINUTE });
  await expect(seat(page)).toHaveAttribute("data-is", "waits");
  await expect(seat(page)).toContainText(/사용 한도가 찼어요\. (\(.\) )?\d\d:\d\d에 풀려요/);
  await expect(seat(page)).toContainText("2시간 54분 남음");
  await expect(row(page)).toContainText("한도가 차서 쉬어요");
  await expect(seat(page).getByRole("button"), "Claude Code goes on by itself").toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("waits.png") });
});

test("a reset days away is told with its day, and a limit met again says so", async ({ page }, testInfo) => {
  await openAtLimit(page, { hitMinutesAgo: 3, resetsInMs: 2 * DAY + 5 * 60 * MINUTE, isWeekly: true, isAgain: true });
  await expect(seat(page)).toContainText(/한도가 또 찼어요\. \(?[일월화수목금토]\)? \d\d:\d\d에 풀려요/);
  await expect(seat(page)).toContainText("풀리면 여기서 이어서 할 수 있어요");
  await page.screenshot({ path: testInfo.outputPath("weekly.png") });
});

for (const locale of ["ko", "en"] as const) {
  test(`one press sends the shown sentence to that task alone, in ${locale}`, async ({ page }, testInfo) => {
    await openAtLimit(page, { hitMinutesAgo: 200, resetsInMs: -10 * MINUTE, locale });
    await expect(seat(page)).toHaveAttribute("data-is", "canGoOn");
    const words = locale === "ko" ? "멈춘 곳부터 이어서 해 줘" : "Continue from where you stopped";
    await expect(seat(page)).toContainText(words);
    expect((await bridgeCalls(page)).sends, "nothing goes out by itself").toHaveLength(0);
    await page.screenshot({ path: testInfo.outputPath(`over-${locale}.png`) });
    await expect(async () => {
      await page.getByTestId("talk-limit-go-on").dblclick({ timeout: 300 });
      await expect(seat(page)).toHaveCount(0, { timeout: 300 });
    }, "a press in the first half second is not taken").toPass();
    const { sends } = await bridgeCalls(page);
    expect(sends.map(({ terminal, text }) => ({ terminal, text }))).toEqual([{ terminal: AGENT_TERMINAL, text: words }]);
    await page.screenshot({ path: testInfo.outputPath(`sent-${locale}.png`) });
  });
}

test("no time is guessed where the account told none", async ({ page }, testInfo) => {
  await openAtLimit(page, { hitMinutesAgo: 10, resetsInMs: null });
  await expect(seat(page)).toHaveAttribute("data-is", "unknown");
  await expect(seat(page)).toContainText("알려 주지 않았어요");
  await expect(seat(page)).not.toContainText(/\d\d:\d\d/);
  await page.screenshot({ path: testInfo.outputPath("unknown.png") });
});
