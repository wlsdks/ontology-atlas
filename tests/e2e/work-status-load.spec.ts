import { expect, test, type Page } from "@playwright/test";

import { CLAUDE, CLAUDE_LATER, bridgeCalls, failOnConsoleNoise, loadGroup, main, openWorkStatus, setLoad, working, type Row } from "./work-status-bridge";

/**
 * Load on Running, with the bridge stubbed: This computer stands its cores and memory against the
 * total and names a cause only when overloaded, every listed session's pid and the start of its
 * running step ride the ask, nothing leaves the panel in either locale or width, and the switch
 * takes the figures away and brings them back with the next sample. The panel's rows are proven in
 * `src/shared/lib/work-status/signals/computer-table.test.ts`, the verdict in
 * `src/shared/lib/work-status/signals/computer-verdict.test.ts`, who a process counts for in
 * `src-tauri/src/work_status/load/tests.rs`.
 */

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const ROWS: Row[] = [main, working("feat/heavy", CLAUDE), working("feat/light", CLAUDE_LATER)];

const CALM_MAC = { memoryUsedBytes: 41 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 5.9, coreCount: 12, gpuPercent: 31, loadAverage1: 4.1, loadAverage5: 3.2 };
/** Over every line: memory critical, the CPU full, the GPU full. */
const OVER_MAC = { ...CALM_MAC, memoryUsedBytes: 62.1 * GB, pressure: "critical", cpuCores: 11.6, gpuPercent: 99, loadAverage1: 34.3, loadAverage5: 34.3 };
const HEAVY = { memoryBytes: 2.4 * GB, cpuCores: 1.6, groups: [loadGroup("agent", 1, 600 * MB, 0.2), loadGroup("node", 4, 900 * MB, 0.9), loadGroup("rust", 2, 500 * MB, 0.4)], agentsElsewhere: [] };
const LIGHT = { memoryBytes: 300 * MB, cpuCores: 0.1, groups: [loadGroup("agent", 1, 300 * MB, 0.1)], agentsElsewhere: [] };
const SESSIONS = {
  [CLAUDE.pid]: { memoryBytes: 18.4 * GB, cpuCores: 3.2, groups: [loadGroup("agent", 1, 400 * MB, 0.2), loadGroup("node", 4, 18 * GB, 3)], stepCpuCores: 3 },
  [CLAUDE_LATER.pid]: { memoryBytes: 5.2 * GB, cpuCores: 2.4, groups: [loadGroup("agent", 1, 5 * GB, 2)], stepCpuCores: null },
};
const sample = (mac: object) => ({ status: "read", worktrees: { "feat-heavy": HEAVY, "feat-light": LIGHT }, outside: [loadGroup("gradleDaemon", 1, 800 * MB, 0.3)], sessions: SESSIONS, mac });

/** The heavy session runs a test it began 40 s before the spec opened; the light one runs no step. */
const STEP_STARTED_MS = Date.now() - 40_000;
const step = (words: string[], startedAtMs: number, endedAtMs: number | null) =>
  ({ tool: "Bash", line: { words, full: words.join(" "), description: null, scriptLines: null, kind: null }, startedAtMs, endedAtMs, failed: false });
const steps = (recent: ReturnType<typeof step>[]) => ({ recent, background: [], question: null, contextTokens: null });
const STEP_SESSIONS = [
  { worktreeId: "feat-heavy", pid: CLAUDE.pid, state: "working", name: "Heavy tests", steps: steps([step(["pnpm", "test"], STEP_STARTED_MS, null)]) },
  { worktreeId: "feat-light", pid: CLAUDE_LATER.pid, state: "replied", name: "Light notes", steps: steps([step(["git", "status"], STEP_STARTED_MS - 50_000, STEP_STARTED_MS - 49_000)]) },
];

const panel = (page: Page) => page.getByTestId("running-computer");

/** Each text in the panel that leaves it or sits under 11.5 px, as `text: reason`. */
const textOutsideThePanel = (page: Page) =>
  panel(page).evaluate((root) => {
    const problems: string[] = [];
    const bounds = root.getBoundingClientRect();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || !node.parentElement) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5) problems.push(`${text}: leaves the panel`);
      }
      if (parseFloat(getComputedStyle(node.parentElement).fontSize) < 11.5) problems.push(`${text}: under 11.5 px`);
    }
    return problems;
  });

test.describe("work status load", () => {
  failOnConsoleNoise();

  test("shows this computer's cores and memory against the total, names a cause only when overloaded, and leaves and returns with its switch", async ({ page }) => {
    await openWorkStatus(page, ROWS, {}, { sessions: STEP_SESSIONS, load: sample(OVER_MAC), width: 1512, height: 900 });
    await expect(panel(page)).toContainText(/11\.6\s*\/\s*12/);
    await expect(panel(page)).toContainText(/62(\.1)?\s*\/\s*64/);
    await expect(panel(page)).toContainText("Memory pressure is critical");
    await expect(panel(page).getByTestId("running-computer-row").first()).toBeVisible();

    // Every listed session's pid rides the ask, with the start of the one step running.
    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(3);
    const asks = (await bridgeCalls(page)).sent.filter((sent) => sent.includes("sessionPids"));
    const last = JSON.parse(asks.at(-1)!) as { sessionPids: number[]; stepStartsMs?: Record<string, number> };
    expect(last.sessionPids.toSorted()).toEqual([CLAUDE.pid, CLAUDE_LATER.pid]);
    expect(last.stepStartsMs).toEqual({ [CLAUDE.pid]: STEP_STARTED_MS });
    // The count line says no load words.
    await expect(page.locator("[data-page-header-row]")).not.toContainText(/Memory is running low|CPU is full|GPU is full|Overloaded/);

    expect(await textOutsideThePanel(page)).toEqual([]);
    await page.setViewportSize({ width: 1040, height: 800 });
    expect(await textOutsideThePanel(page)).toEqual([]);
    // What eats the memory keeps its whole name, at the largest text too.
    const cutPrograms = () => panel(page).getByTestId("running-computer-row").evaluateAll((rows) =>
      rows.map((row) => row.firstElementChild as HTMLElement).filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent));
    expect(await cutPrograms()).toEqual([]);
    await page.evaluate(() => document.documentElement.setAttribute("data-text-size", "larger"));
    expect(await cutPrograms()).toEqual([]);
    await page.evaluate(() => document.documentElement.removeAttribute("data-text-size"));

    // The figures follow the next sample.
    await setLoad(page, sample(CALM_MAC));
    await expect(panel(page)).toContainText(/5\.9\s*\/\s*12/);
    await expect(panel(page)).toContainText(/41(\.0)?\s*\/\s*64/);

    // Off, the panel keeps no old figure; on again, the next sample brings them back.
    await page.getByTestId("work-status-reads-open").click();
    const load = page.getByTestId("work-status-read-load");
    await load.getByRole("radio", { name: "Off" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
    await page.keyboard.press("Escape");
    await expect(panel(page)).not.toContainText(/\d\s*\/\s*12/);
    const samplesWhileOff = (await bridgeCalls(page)).loadSamples;
    await page.getByTestId("work-status-reads-open").click();
    await load.getByRole("radio", { name: "On" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(true);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toContainText(/5\.9\s*\/\s*12/);
    expect((await bridgeCalls(page)).loadSamples).toBeGreaterThan(samplesWhileOff);
    // Calm, no cause is named.
    await expect(panel(page)).not.toContainText("Memory pressure is critical");
    expect(await textOutsideThePanel(page)).toEqual([]);

    // A new page starts from the bridge's first sample again.
    await page.goto("/ko/work-status/");
    await page.getByTestId("work-status-choose").click();
    await expect(panel(page)).toContainText(/11\.6\s*\/\s*12/);
    expect(await textOutsideThePanel(page)).toEqual([]);
    await page.setViewportSize({ width: 1512, height: 900 });
    expect(await textOutsideThePanel(page)).toEqual([]);
  });
});
