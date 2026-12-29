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
const sessionRow = (page: Page, name: string) => page.getByTestId("computer-session").filter({ hasText: name });
/** Until the page has drawn from `count` more readings: one comes every five seconds. */
const moreReadings = async (page: Page, count: number) => {
  const { loadSamples } = await bridgeCalls(page);
  await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThan(loadSamples + count - 1);
};
const open = async (page: Page) => {
  await openResources(page, BUSY, { samples: SESSIONS, width: 1728, height: 1085 });
  await page.getByTestId("monitor-see-all").click();
  await expect(page.getByTestId("computer-table")).toBeVisible();
};

test.describe("This computer at a glance", () => {
  failOnConsoleNoise();

  test("draws a share of this Mac as wide for cores as for memory, on one line down the page", async ({ page }) => {
    await open(page);
    const drawn = await page.locator("[data-row]").evaluateAll((rows) => rows.flatMap((row) => {
      const figures = [...row.querySelectorAll('[data-testid="computer-figure"]')].map((figure) => Number.parseFloat(figure.textContent!));
      const bars = ["cores", "gb"].map((of) => row.querySelector(`[data-testid="computer-row-${of}"]`)?.getBoundingClientRect() ?? null);
      return bars[0] && bars[1] ? [{ cores: figures[0]!, gb: figures[1]!, wide: bars.map((bar) => bar!.width), left: bars.map((bar) => bar!.left) }] : [];
    }));
    const both = drawn.find(({ cores, gb }) => cores >= 0.5 && gb >= 1.5)!;
    expect(both, "a row with both bars").toBeDefined();
    // Figures are said to a tenth, so the widths agree to a tenth's part.
    expect(both.wide[0]! / (both.cores / 18) / (both.wide[1]! / (both.gb / 64))).toBeCloseTo(1, 0);
    for (const at of [0, 1]) expect(new Set(drawn.map(({ left }) => Math.round(left[at]!))).size).toBe(1);
  });

  for (const width of [1040, 1440]) {
    test(`cuts no figure and no press at ${width}`, async ({ page }) => {
      await openResources(page, { ...BUSY, sessions: CALM.sessions }, { width, height: 800 });
      await page.getByTestId("monitor-see-all").click();
      await expect(page.getByTestId("computer-table")).toBeVisible();
      expect(await page.getByTestId("computer-overview").evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      const cut = await page.locator("[data-row]").evaluateAll((rows) => rows.flatMap((row) => {
        const edge = row.getBoundingClientRect().right;
        return [...row.querySelectorAll("button")].filter((button) => button.getBoundingClientRect().right > edge).map((button) => button.textContent);
      }));
      expect(cut).toEqual([]);
    });
  }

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
    await expect(page.getByTestId("computer-table")).toContainText("Measuring CPU");
    await expect(page.getByTestId("this-computer")).not.toContainText("0.0");
  });

  test("lights a row's own part of the bars, for the pointer and for the keyboard", async ({ page }) => {
    await open(page);
    const lit = page.locator('[data-testid="computer-part"][data-lit]');
    await sessionRow(page, "Shorten the notes").hover();
    await expect(lit).toHaveCount(2);
    expect(await lit.evaluateAll((all) => new Set(all.map((each) => each.getAttribute("data-part"))).size)).toBe(1);
    await page.mouse.move(0, 0);
    await expect(lit).toHaveCount(0);
    await sessionRow(page, "Rename the export").getByTestId("computer-unfold").focus();
    await expect(lit).toHaveCount(2);
  });

  test("shows all agents and all programs at a press of the keyboard, which keeps its place", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("computer-agent")).toHaveCount(5);
    await page.getByTestId("computer-more-agents").press("Enter");
    await expect(page.getByTestId("computer-agent")).toHaveCount(7);
    const more = page.getByTestId("computer-more-programs");
    await more.press("Enter");
    await expect(page.getByTestId("computer-program")).toHaveCount(BUSY.outsidePrograms!.programs.length);
    await expect(page.getByTestId("computer-programs-rest")).toContainText("7 other programs");
    await expect(more).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("computer-program")).toHaveCount(7);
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
