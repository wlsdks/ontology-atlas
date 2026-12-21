import { expect, test, type Page } from "@playwright/test";

import { CLAUDE, CLAUDE_LATER, bridgeCalls, failOnConsoleNoise, main, openWorkStatus, room, setLoad, working, type Row } from "./work-status-bridge";

/**
 * Load on Workshop, with the bridge stubbed: the computer row stands every figure against its
 * capacity, the header says no load words, every listed session's pid rides the ask in either
 * arrangement, nothing leaves the row in either locale or width, and the switch removes the row and
 * brings it back with the next sample. The verdict rule is proven in
 * `src/shared/lib/work-status/signals/computer-verdict.test.ts`, the forms in `src/shared/ui/measure/`,
 * who a process counts for in `src-tauri/src/work_status/load/tests.rs`.
 */

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const ROWS: Row[] = [main, working("feat/heavy", CLAUDE), working("feat/light", CLAUDE_LATER)];
const group = (tool: string, count: number, memoryBytes: number, cpuCores: number | null) => ({ tool, count, memoryBytes, cpuCores });

const CALM_MAC = { memoryUsedBytes: 41 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 5.9, coreCount: 12, gpuPercent: 31, loadAverage1: 4.1, loadAverage5: 3.2 };
/** Over every line the header used to word: memory critical, the CPU full, the GPU full. */
const OVER_MAC = { ...CALM_MAC, memoryUsedBytes: 62.1 * GB, pressure: "critical", cpuCores: 11.6, gpuPercent: 99, loadAverage1: 34.3, loadAverage5: 34.3 };
const HEAVY = {
  memoryBytes: 2.4 * GB,
  cpuCores: 1.6,
  groups: [group("agent", 1, 600 * MB, 0.2), group("node", 4, 900 * MB, 0.9), group("rust", 2, 500 * MB, 0.4), group("other", 2, 40 * MB, 0.02)],
  agentsElsewhere: [],
};
const LIGHT = { memoryBytes: 300 * MB, cpuCores: 0.1, groups: [group("agent", 1, 300 * MB, 0.1)], agentsElsewhere: [{ pid: CLAUDE.pid, worktreeId: "feat-heavy" }] };
const SESSIONS = {
  [CLAUDE.pid]: { memoryBytes: 18.4 * GB, cpuCores: 3.2, groups: [group("node", 4, 18 * GB, 3)] },
  [CLAUDE_LATER.pid]: { memoryBytes: 5.2 * GB, cpuCores: 2.4, groups: [group("agent", 1, 5 * GB, 2)] },
};

const sample = (mac: object) => ({ status: "read", worktrees: { "feat-heavy": HEAVY, "feat-light": LIGHT }, outside: [group("gradleDaemon", 1, 800 * MB, 0.3)], sessions: SESSIONS, mac });

/** Each text in the row that leaves its own column or sits under 11.5 px, as `text: reason`. */
const textOutsideTheRow = (page: Page) =>
  page.getByTestId("workshop-computer-row").evaluate((row) => {
    const problems: string[] = [];
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || !node.parentElement) continue;
      const cell = [...row.children].find((child) => child.contains(node)) ?? row;
      const bounds = cell.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5 || rect.top < bounds.top - 0.5 || rect.bottom > bounds.bottom + 0.5) problems.push(`${text}: leaves its column`);
      }
      if (parseFloat(getComputedStyle(node.parentElement).fontSize) < 11.5) problems.push(`${text}: under 11.5 px`);
    }
    return problems;
  });

test.describe("work status load", () => {
  failOnConsoleNoise();

  test("says the cores are nearly all in use under a calm load average, and offers no room for more", async ({ page }) => {
    await openWorkStatus(page, ROWS, {}, { load: sample({ ...CALM_MAC, cpuCores: 11.8 }), width: 1512, height: 900 });
    const row = page.getByTestId("workshop-computer-row");
    await expect(row.getByTestId("workshop-computer-verdict")).toHaveText("Busy");
    await expect(row.getByTestId("workshop-computer-cause")).toHaveText("11.8 of 12 cores in use");
    await expect(row.getByTestId("workshop-computer-fit")).not.toContainText("fits about");
  });

  test("shows this computer in figures against their capacity, keeps the header free of load words, and leaves and returns with its switch", async ({ page }) => {
    await openWorkStatus(page, ROWS, {}, { load: sample(OVER_MAC), width: 1512, height: 900 });
    const row = page.getByTestId("workshop-computer-row");
    await expect(row.getByTestId("workshop-computer-verdict")).toHaveText("Overloaded");
    await expect(row.getByTestId("workshop-computer-cause")).toHaveText("Memory pressure is critical");
    await expect(row.getByTestId("workshop-computer-cores")).toContainText("11.6 / 12");
    await expect(row.getByTestId("workshop-computer-memory")).toContainText("62.1 / 64");
    await expect(row.getByTestId("workshop-computer-memory").locator('[data-level-tone="act"]')).toHaveCount(1);
    await expect(row.getByTestId("workshop-computer-fit")).toContainText("2 of 2fits about 1 at once");
    await expect(room(page, "feat/heavy").getByTestId("work-room-load-fact")).toBeVisible();

    // Two samples over every line: the header once said memory, CPU and GPU words here.
    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(3);
    const header = page.locator("[data-page-header-row]");
    await expect(header).not.toContainText(/Memory is running low|CPU is full|GPU is full/);
    // By folder, the arrangement shown, still sends every listed session's pid.
    const asks = (await bridgeCalls(page)).sent.filter((sent) => sent.includes("sessionPids"));
    expect(asks.at(-1)).toContain(`"sessionPids":[${CLAUDE.pid},${CLAUDE_LATER.pid}]`);

    expect(await textOutsideTheRow(page)).toEqual([]);
    await page.setViewportSize({ width: 1040, height: 800 });
    expect(await textOutsideTheRow(page)).toEqual([]);

    // The figures follow the next sample; the verdict steps down only after six samples under its line.
    await setLoad(page, sample(CALM_MAC));
    await expect(row.getByTestId("workshop-computer-cores")).toContainText("5.9 / 12");
    await expect(row.getByTestId("workshop-computer-memory")).toContainText("41.0 / 64");
    await expect(row.getByTestId("workshop-computer-verdict")).toHaveText("Overloaded");

    await page.getByTestId("work-status-reads-open").click();
    const load = page.getByTestId("work-status-read-load");
    await load.getByRole("radio", { name: "Off" }).click();
    await expect(page.getByTestId("work-status-load-now")).toHaveText("Atlas does not read memory, CPU or GPU use, so no room or heading shows them.");
    await expect(row).toHaveCount(0);
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
    const samplesWhileOff = (await bridgeCalls(page)).loadSamples;
    await load.getByRole("radio", { name: "On" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(true);
    // Switched on again, the first sample sets the verdict at once.
    await expect(row.getByTestId("workshop-computer-verdict")).toHaveText("Room to spare");
    expect((await bridgeCalls(page)).loadSamples).toBeGreaterThan(samplesWhileOff);
    await page.keyboard.press("Escape");
    // Calm, the room estimate grows: the longest line the name column holds at 1040.
    await expect(row.getByTestId("workshop-computer-fit")).toContainText("2 of 2fits about 18 at once");
    expect(await textOutsideTheRow(page)).toEqual([]);

    await page.goto("/ko/work-status/");
    await page.getByTestId("work-status-choose").click();
    await expect(row.getByTestId("workshop-computer-verdict")).toHaveText("과부하");
    expect(await textOutsideTheRow(page)).toEqual([]);
    await page.setViewportSize({ width: 1512, height: 900 });
    expect(await textOutsideTheRow(page)).toEqual([]);
  });
});
