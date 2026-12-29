import { expect, test, type Page } from "@playwright/test";

import { CODE_FOLDER_ROUTES } from "../audited-routes";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { FIVE, monitorWorld } from "../monitor-sessions-fixture";
import { visitInApp } from "../navigate-in-app";
import { openWorkStatus } from "../work-status-bridge";

/**
 * What the app costs while nobody looks. A covered or minimised window is a hidden page, and each
 * call it makes wakes the page, the app and often Git. Every screen is left alone for a minute of
 * the page's clock and its calls to Rust are counted, so a new repeated look that forgets to stop
 * is named here with its screen. The CPU itself is measured with `pnpm walk … window:covered idle:60`.
 */

const MINUTE_MS = 60_000;
/** The page's clock goes on in steps, each once the answers are in: a look waits for its last answer before it is due again. */
const STEP_MS = 500;
/** How often a step asks whether the answers are in. A call that is never answered holds a step no longer. */
const LOOKS_FOR_ANSWERS = 20;

/** One call of a kind is a screen that was still arriving when it was hidden; a second one is a repeated look. */
const ONCE = 1;

/** What may repeat in a hidden minute, and how often: it must reach a person who looks elsewhere. */
const GOES_ON = new Map([
  // A disk that is short stops builds, and a system notice says so.
  ["build_output_rule_news", 6],
]);

const MONITOR = "/ko/work-status/";

/** Repeated looks the faked app does not answer. Refused, they would come a minute apart, as after any failure, and pass for quiet. */
const ANSWERS: Readonly<Record<string, unknown>> = { vault_history_stamp: "one-commit", git_recheck_state: null };

interface CountedWindow {
  __asked: Record<string, number>;
  __unanswered: number;
}

/** Counts every call by its command, in front of whatever the faked app answers. */
const countCalls = (page: Page) =>
  page.evaluate((answers) => {
    const counted = window as unknown as CountedWindow;
    counted.__asked = {};
    counted.__unanswered = 0;
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } }).__TAURI_INTERNALS__;
    const answer = internals.invoke.bind(internals);
    internals.invoke = (command, ...rest) => {
      counted.__asked[command] = (counted.__asked[command] ?? 0) + 1;
      counted.__unanswered += 1;
      const answered = command in answers ? Promise.resolve(answers[command]) : answer(command, ...rest);
      const isIn = () => { counted.__unanswered -= 1; };
      answered.then(isIn, isIn);
      return answered;
    };
  }, ANSWERS);

const setHidden = (page: Page, isHidden: boolean) =>
  page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => state === "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, isHidden ? "hidden" : "visible");

async function runFor(page: Page, ms: number) {
  for (let left = ms; left > 0; left -= STEP_MS) {
    await page.clock.runFor(STEP_MS);
    for (let look = 0; look < LOOKS_FOR_ANSWERS; look += 1) {
      if ((await page.evaluate(() => (window as unknown as CountedWindow).__unanswered)) === 0) break;
    }
  }
}

/** The calls of the next minute. What was under way when it began has ended by then. */
async function callsOfAMinute(page: Page): Promise<Record<string, number>> {
  await runFor(page, 2_000);
  await page.evaluate(() => { (window as unknown as CountedWindow).__asked = {}; });
  await runFor(page, MINUTE_MS);
  return page.evaluate(() => (window as unknown as CountedWindow).__asked);
}

/** What a hidden minute of the screen now open repeated beyond `GOES_ON`. */
async function tooManyOf(page: Page, route: string): Promise<string[]> {
  await setHidden(page, true);
  const asked = await callsOfAMinute(page);
  await setHidden(page, false);
  return Object.entries(asked)
    .filter(([command, count]) => count > (GOES_ON.get(command) ?? ONCE))
    .map(([command, count]) => `${route} asked ${command} ${count} times`);
}

test("a screen nobody sees asks Rust for almost nothing", async ({ page }) => {
  await page.clock.install();
  // The offer to clear build cache arrives once, three minutes after the start, in the middle of some screen's minute.
  await page.addInitScript(() => localStorage.setItem("atlas.autoClear.offer", "off"));
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  await countCalls(page);

  const seen = await callsOfAMinute(page);
  expect(seen.vault_history_stamp, "the open folder's history is looked at each 1.5 s while the window is seen").toBeGreaterThan(30);

  const tooMany: string[] = [];
  for (const route of CODE_FOLDER_ROUTES.filter((each) => each !== MONITOR)) {
    await visitInApp(page, route);
    tooMany.push(...(await tooManyOf(page, route)));
  }
  expect(tooMany).toEqual([]);
});

test("Monitor, which looks the most, stops while nobody sees it and looks again when somebody does", async ({ page }) => {
  await page.clock.install();
  const { rows, activity, sessions } = monitorWorld(Date.now(), FIVE);
  await openWorkStatus(page, rows, activity, { system: "macos", sessions, locale: "ko", width: 1512, height: 900 });
  await countCalls(page);

  expect((await callsOfAMinute(page)).work_status_agent_sessions, "read while it is seen").toBeGreaterThan(5);
  expect(await tooManyOf(page, MONITOR)).toEqual([]);
  expect((await callsOfAMinute(page)).work_status_agent_sessions, "read once it is seen again").toBeGreaterThan(5);
});
