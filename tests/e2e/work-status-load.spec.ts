import { expect, test } from "@playwright/test";

import { CLAUDE, CLAUDE_LATER, bridgeCalls, failOnConsoleNoise, main, openWorkStatus, room, working, type Row } from "./work-status-bridge";

/**
 * Load on Work status, with the bridge stubbed: the switch removes it everywhere and stops the
 * reads. Which room shows a load fact, its tool groups, the first and failed samples and the header
 * thresholds are proven in `src/shared/lib/work-status/signals/load.test.ts`; who a process counts
 * for in `src-tauri/src/work_status/load/tests.rs`.
 */

const GB = 1_000_000_000;
const MB = 1_000_000;
const ROWS: Row[] = [main, working("feat/heavy", CLAUDE), working("feat/light", CLAUDE_LATER)];
const group = (tool: string, count: number, memoryBytes: number, cpuCores: number | null) => ({ tool, count, memoryBytes, cpuCores });

const MAC = { memoryUsedBytes: 41 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 4.2, coreCount: 18, gpuPercent: 31 };
const HEAVY = {
  memoryBytes: 2.4 * GB,
  cpuCores: 1.6,
  groups: [
    group("agent", 1, 600 * MB, 0.2), group("node", 4, 900 * MB, 0.9), group("rust", 2, 500 * MB, 0.4), group("java", 1, 200 * MB, 0.05),
    group("python", 1, 100 * MB, 0.02), group("git", 3, 60 * MB, 0.01), group("other", 2, 40 * MB, 0.02),
  ],
  agentsElsewhere: [],
};
const LIGHT = { memoryBytes: 300 * MB, cpuCores: 0.1, groups: [group("agent", 1, 300 * MB, 0.1)], agentsElsewhere: [{ pid: CLAUDE.pid, worktreeId: "feat-heavy" }] };

function sample() {
  return { status: "read", worktrees: { "feat-heavy": HEAVY, "feat-light": LIGHT }, outside: [group("gradleDaemon", 1, 800 * MB, 0.3)], mac: MAC };
}

test.describe("work status load", () => {
  failOnConsoleNoise();

  test("removes load from every room and the header at its switch, and brings it back", async ({ page }) => {
    await openWorkStatus(page, ROWS, {}, { load: sample() });
    const heavy = room(page, "feat/heavy");
    await expect(heavy.getByTestId("work-room-load-fact")).toBeVisible();

    await page.getByTestId("work-status-reads-open").click();
    const row = page.getByTestId("work-status-read-load");
    await row.getByRole("radio", { name: "Off" }).click();
    await expect(page.getByTestId("work-status-load-now")).toHaveText("Atlas does not read memory, CPU or GPU use, so no room or heading shows them.");
    await expect(heavy.getByTestId("work-room-load-fact")).toHaveCount(0);
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
    await page.keyboard.press("Escape");
    await heavy.locator("[data-room-press]").click();
    await expect(page.getByTestId("work-room-panel")).toBeVisible();
    await expect(page.getByTestId("work-room-panel-load")).toHaveCount(0);

    await page.getByTestId("work-status-reads-open").click();
    await row.getByRole("radio", { name: "On" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(true);
    await expect(heavy.getByTestId("work-room-load-fact")).toBeVisible();
  });
});
