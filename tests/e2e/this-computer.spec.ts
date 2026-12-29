import { expect, test, type Page } from "@playwright/test";

import type { LoadRead } from "../../src/shared/lib/work-status/tauri-work-status";

import { CALM, openResources } from "./monitor-resources-fixture";
import type { SampleSession } from "./monitor-sessions-fixture";
import { bridgeCalls, failOnConsoleNoise, setLoad } from "./work-status-bridge";

/** This computer at a glance, in the built app with made-up programs. What is worked out of a reading is proven in `src/views/this-computer/model/`. */

const GB = 1024 ** 3;
const agent = (folder: string, gb: number) => ({ tool: "codex" as const, folder: [folder], load: { cpuCores: 0.2, memoryBytes: gb * GB, stepCpuCores: null, groups: [{ tool: "agent" as const, count: 1, cpuCores: 0.2, memoryBytes: gb * GB }] } });
const BUSY: LoadRead = {
  ...CALM,
  sessions: { 501: CALM.sessions[501]!, 502: CALM.sessions[502]! },
  mac: { ...CALM.mac!, cpuCores: 6 },
  outsidePrograms: {
    ...CALM.outsidePrograms!,
    rest: { programs: 7, count: 60, cpuCores: 0.1, memoryBytes: GB },
    agents: ["shop", "blog", "wiki", "notes", "maps", "games", "tools"].map((folder, index) => agent(folder, 1 - index / 10)),
  },
};
const SESSIONS: SampleSession[] = [
  { branch: "feat/one", pid: 501, name: "Rename the export", steps: [{ words: ["cargo", "test"], startedAgoS: 20, endedAgoS: null }] },
  { branch: "feat/two", pid: 502, name: "Shorten the notes", steps: [{ words: ["ls"], startedAgoS: 40, endedAgoS: 35 }] },
];
const columns = (page: Page) => page.getByTestId("computer-column");
const bars = (page: Page, of: "cores" | "gb") => page.getByTestId(`computer-column-${of}`);
/** Until the page has drawn from `count` more readings: one comes every five seconds. */
const moreReadings = async (page: Page, count: number) => {
  const { loadSamples } = await bridgeCalls(page);
  await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThan(loadSamples + count - 1);
};
const open = async (page: Page) => {
  await openResources(page, BUSY, { samples: SESSIONS, width: 1728, height: 1085 });
  await page.getByTestId("monitor-see-all").click();
  await expect(columns(page).first()).toBeVisible();
};

test.describe("This computer at a glance", () => {
  failOnConsoleNoise();

  test("draws a share of this Mac as high for cores as for memory, and cuts no column", async ({ page }) => {
    await open(page);
    const drawn = await page.evaluate(() => [...document.querySelectorAll('[data-testid="computer-column"]')].map((column) => {
      const heightOf = (of: string) => column.querySelector(`[data-testid="computer-column-${of}"]`)?.getBoundingClientRect().height ?? 0;
      const [, cores = "0", gb = "0"] = /(?:([\d.]+) cores?, )?([\d.]+) GB/i.exec(column.getAttribute("title") ?? "") ?? [];
      return { cores: Number(cores), gb: Number(gb), coresHigh: heightOf("cores"), gbHigh: heightOf("gb") };
    }));
    const both = drawn.find(({ cores, gb, coresHigh, gbHigh }) => cores >= 0.5 && gb >= 0.5 && coresHigh > 0 && gbHigh > 0)!;
    expect(both, "a column with both kinds").toBeDefined();
    // Figures are said to a tenth, so the heights agree to a tenth's part.
    expect(both.coresHigh / (both.cores / 18) / (both.gbHigh / (both.gb / 64))).toBeCloseTo(1, 0);
    const canvas = await page.getByTestId("computer-glance").boundingBox();
    for (const bar of [...(await bars(page, "cores").all()), ...(await bars(page, "gb").all())]) expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(canvas!.y);
  });

  test("says no zero for cores that were not read", async ({ page }) => {
    await open(page);
    const unread = <T extends { cpuCores: number | null }>(of: T): T => ({ ...of, cpuCores: null });
    await setLoad(page, {
      ...BUSY,
      sessions: Object.fromEntries(Object.entries(BUSY.sessions).map(([pid, load]) => [pid, { ...unread(load), groups: load.groups.map(unread) }])),
      mac: { ...BUSY.mac!, cpuCores: null },
      outsidePrograms: null,
    });
    await moreReadings(page, 2);
    await expect(columns(page).first(), "the last heights stay").toBeVisible();
    await expect(page.getByTestId("this-computer")).not.toContainText("0.0");
  });

  test("folds the open session when another opens", async ({ page }) => {
    await openResources(page, { ...BUSY, sessions: CALM.sessions }, { width: 1280, height: 800 });
    await page.getByTestId("monitor-see-all").click();
    const open = page.locator('[data-testid="computer-session"][data-open="true"]');
    await expect(open.first()).toBeVisible();
    const before = await open.evaluateAll((all) => all.map((each) => each.getAttribute("data-session")));
    const unfold = page.getByTestId("computer-unfold").first();
    const next = await page.locator('[data-testid="computer-session"]', { has: unfold }).first().getAttribute("data-session");
    expect(before).not.toContain(next);
    await unfold.click();
    await expect(page.locator(`[data-session="${next}"]`)).toHaveAttribute("data-open", "true");
    await expect(open).toHaveCount(before.length);
  });

  test("shows the agents without room at a press, and lets the keyboard reach each", async ({ page }) => {
    await open(page);
    const folders = () => page.locator('[data-testid="computer-column"][title^="Codex, "]').evaluateAll((all) => all.map((each) => each.getAttribute("title")));
    const first = await folders();
    await page.getByTestId("computer-more-agents").click();
    expect(await folders()).not.toEqual(first);
    await page.getByTestId("computer-more-agents").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-testid="computer-column"]:focus')).toHaveCount(1);
  });

  test("opens the list at a program with the keyboard's place, and gives the place back", async ({ page }) => {
    await open(page);
    await page.locator('button[data-testid="computer-column"]').filter({ hasText: "Sample Models" }).press("Enter");
    const more = page.getByTestId("computer-more-programs");
    await expect(more).toBeFocused();
    await expect(page.getByTestId("computer-program").last()).toContainText("7 more");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("computer-program-list")).toHaveCount(0);
    await expect(more).toBeFocused();
  });

  test("watches no file and asks Git for no worktree until the chart shows commits", async ({ page }) => {
    await open(page);
    const asked = async () => (await bridgeCalls(page)).invoked.filter(({ command }) => /file_pulse$|activity/.test(command) && !/pause|set_/.test(command)).length;
    await moreReadings(page, 1);
    const before = await asked();
    await moreReadings(page, 2);
    expect(await asked()).toBe(before);
    await page.getByTestId("computer-views").getByRole("tab").nth(1).click();
    await expect.poll(asked).toBeGreaterThan(before);
  });
});
