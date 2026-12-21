import { expect, test, type Locator, type Page } from "@playwright/test";

import { CLAUDE, CLAUDE_LATER, bridgeCalls, failOnConsoleNoise, main, openWorkStatus, row, setPulse, stepsAt, working, type Row } from "./work-status-bridge";

/**
 * The file-change pulse on Running, with the bridge stubbed: a counted change in a folder one agent
 * alone holds is a mark at its time on that agent's lane, and on no other; a folder two agents
 * share marks neither; the lane is redrawn once a read with nothing moving in between, and the
 * switch stops the pulse. Rust's own counting is proven in
 * `src-tauri/src/work_status/file_pulse/tests.rs`, the lane's marks in
 * `src/shared/lib/work-status/signals/clock-lanes.test.ts`.
 */

const STEP_MS = 10_000;
const SHARED = [103, 104];
const ROWS: Row[] = [
  main,
  working("feat/pulse-a", CLAUDE),
  working("feat/pulse-b", CLAUDE_LATER),
  row("feat/pulse-shared", { agentProcesses: SHARED.map((pid) => ({ pid, tool: "claudeCode", startedAt: CLAUDE.start, terminal: null })) }),
  row("feat/no-agent"),
];
/** Each agent runs one step, begun at a time no ten-second step starts on. */
const sessions = (nowMs: number) => [
  { worktreeId: "feat-pulse-a", pid: CLAUDE.pid, name: "Pulse A" },
  { worktreeId: "feat-pulse-b", pid: CLAUDE_LATER.pid, name: "Pulse B" },
  ...SHARED.map((pid, index) => ({ worktreeId: "feat-pulse-shared", pid, name: `Shared ${index + 1}` })),
].map((session) => ({ ...session, state: "working", model: "claude-opus", subagents: { status: "read", running: [], unknown: 0 }, steps: stepsAt(nowMs, [{ words: ["pnpm", "dev"], startedAgoS: 30.123, endedAgoS: null }]) }));

const watched = (lastChangeAtMs: number | null, steps: { atMs: number; count: number }[] = []) => ({ watched: true, lastChangeAtMs, steps });
const quiet = { "feat-pulse-a": watched(null), "feat-pulse-b": watched(null), "feat-pulse-shared": watched(null), "feat-no-agent": watched(null) };

/** A change counted now in `key`; returns the pulse and the start of the step it falls in. */
function changedNow(key: string, count: number) {
  const nowMs = Date.now();
  const atMs = Math.floor(nowMs / STEP_MS) * STEP_MS;
  return { pulse: { worktrees: { ...quiet, [key]: watched(nowMs, [{ atMs, count }]) } }, atMs };
}

const agentRow = (page: Page, name: string) => page.getByTestId("running-row").filter({ hasText: name });
/** The times of the marks on an agent's own lane. */
const leadMarks = (locator: Locator) =>
  locator.getByTestId("running-lane").first().getByTestId("running-mark").evaluateAll((marks) => marks.map((mark) => Number(mark.getAttribute("data-at-ms"))));

/** Waits until the page has asked for the pulse `more` times beyond what it had asked when called. */
async function answered(page: Page, more = 1) {
  const from = (await bridgeCalls(page)).pulseAsks;
  await expect.poll(async () => (await bridgeCalls(page)).pulseAsks).toBeGreaterThanOrEqual(from + more);
}

/**
 * Animations running anywhere on the page: none while nothing happens. Counted two frames on, because
 * under Reduce Motion a style change in this frame still starts the kill rule's 0.01 ms transition, and
 * it reads as running until the timeline next advances. Anything a frame long or longer still counts.
 */
const runningAnimations = (page: Page) => page.evaluate(async () => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return document.getAnimations().filter((animation) => animation.playState === "running").length;
});

test.describe("work status file-change pulse", () => {
  failOnConsoleNoise();

  for (const motion of ["no-preference", "reduce"] as const) {
    test(`marks a change on the lane of the one agent in its folder, and on no other, with nothing moving (${motion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await openWorkStatus(page, ROWS, {}, { sessions: sessions(Date.now()), pulse: { worktrees: quiet }, width: 1440, height: 900 });
      const a = agentRow(page, "Pulse A");
      await expect(a).toBeVisible();
      await answered(page);
      expect(await runningAnimations(page), "animations running before any change").toBe(0);

      const one = changedNow("feat-pulse-a", 3);
      await setPulse(page, one.pulse);
      await expect.poll(() => leadMarks(a), "the change's mark on its agent's lane").toContain(one.atMs);
      expect(await leadMarks(agentRow(page, "Pulse B")), "marks on another agent's lane").not.toContain(one.atMs);
      expect(await runningAnimations(page), "animations running once the change is marked").toBe(0);

      // Two agents in one folder: the change is neither's.
      const shared = changedNow("feat-pulse-shared", 2);
      await setPulse(page, shared.pulse);
      await answered(page, 2);
      for (const name of ["Shared 1", "Shared 2"]) expect(await leadMarks(agentRow(page, name)), `${name}'s lane`).not.toContain(shared.atMs);
    });
  }

  test("stops asking at its switch, and drops the marks it drew", async ({ page }) => {
    await openWorkStatus(page, ROWS, {}, { sessions: sessions(Date.now()), pulse: { worktrees: quiet }, width: 1440, height: 900 });
    const a = agentRow(page, "Pulse A");
    const one = changedNow("feat-pulse-a", 1);
    await setPulse(page, one.pulse);
    await expect.poll(() => leadMarks(a)).toContain(one.atMs);

    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-pulse").getByRole("radio", { name: "Off" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).pulseOn).toBe(false);
    await page.keyboard.press("Escape");
    await expect.poll(() => leadMarks(a), "the change's mark once the pulse is off").not.toContain(one.atMs);
    const asksWhileOff = (await bridgeCalls(page)).pulseAsks;
    // Two session reads later the pulse has still not been asked.
    const reads = (await bridgeCalls(page)).asks;
    await expect.poll(async () => (await bridgeCalls(page)).asks).toBeGreaterThanOrEqual(reads + 2);
    expect((await bridgeCalls(page)).pulseAsks).toBe(asksWhileOff);
  });
});
