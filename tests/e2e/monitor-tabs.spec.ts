import { expect, test, type Page } from "@playwright/test";

import type { LoadRead } from "../../src/shared/lib/work-status/tauri-work-status";

import { elsewhereRowOf, elsewhereRows, workRows } from "./work-screen-fixture";
import { FOUR_PIDS, REPO_ROOT, bridgeCalls, failOnConsoleNoise, openMonitorFour, openView, setLoad, setSessions } from "./work-status-bridge";

/**
 * Moving about in Work, with the bridge stubbed: the list never leaves, the worktrees and this computer open
 * beside it from its foot, each with its place in the address, and Back. The address's rules are proven in
 * `src/views/work-status/model/monitor-address.test.ts`, which figure stands when in
 * `src/views/work-status/ui/bar/computer-vitals.test.ts`, and the rows of the foot in `ui/work/Places.test.tsx`.
 */

const GB = 1024 ** 3;
const VIEWS = ["timeline", "resources", "worktrees"] as const;
const tab = (page: Page, key: string) => page.getByTestId(`monitor-tab-${key}`);
const query = (page: Page) => new URL(page.url()).search;
const historyLength = (page: Page) => page.evaluate(() => window.history.length);
const computer = (page: Page) => page.getByTestId("work-computer");
const list = (page: Page) => page.getByTestId("work-list");
const line = (page: Page, id: string) => page.locator(`[data-testid="worktree-line"][data-worktree-id="${id}"]`);
const sessionButton = (page: Page, id: string) => line(page, id).getByRole("button");
/** The one row of the list that is open, by its first words. */
const openRow = (page: Page) => list(page).locator('[aria-current="true"]');

test.describe("Moving about in Work", () => {
  failOnConsoleNoise();

  test("keeps the list beside every place, marks the one that is open, and walks back through them", async ({ page }) => {
    await openMonitorFour(page);
    await expect(openRow(page)).toHaveText("New task");
    const places = [["work-worktrees", "Worktrees", "?view=worktrees"], ["work-computer", "This computer", "?view=resources"]] as const;
    for (const [row, name, address] of places) {
      await page.getByTestId(row).click();
      await expect(openRow(page)).toHaveCount(1);
      await expect(openRow(page)).toContainText(name);
      await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
      await expect(page.getByTestId("work-place")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 }), "the page is still Work").toHaveText("Work");
      expect(query(page)).toBe(address);
    }
    await tab(page, "timeline").click();
    await expect(page.getByRole("tabpanel")).toHaveAttribute("id", "monitor-tabpanel-timeline");
    await expect(openRow(page), "the chart is this computer's too").toContainText("This computer");
    await page.goBack();
    await expect(tab(page, "resources")).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(openRow(page)).toContainText("Worktrees");
    await page.goBack();
    await expect(openRow(page)).toHaveText("New task");
    await expect(page.getByTestId("work-place")).toHaveCount(0);
  });

  test("leaves this computer by any row, by the same row again, by Escape and by the rail", async ({ page }) => {
    await openMonitorFour(page);
    const ways: [string, () => Promise<void>, string | RegExp][] = [
      ["a session", () => elsewhereRowOf(page, "Export as CSV").click(), /^Export as CSV/],
      ["New task", () => page.getByTestId("work-new").click(), "New task"],
      ["the same row", () => computer(page).click(), "New task"],
      ["Escape", () => page.keyboard.press("Escape"), "New task"],
      ["the rail", () => page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click(), "New task"],
    ];
    for (const [way, leave, opens] of ways) {
      await computer(page).click();
      await expect(tab(page, "resources"), way).toHaveAttribute("aria-selected", "true");
      await leave();
      await expect(page.getByTestId("work-place"), way).toHaveCount(0);
      await expect(openRow(page), way).toHaveText(opens);
      expect(new URLSearchParams(query(page)).get("view"), way).toBeNull();
    }
    // A session that was open is open again after one Escape, not lost behind a second one.
    await elsewhereRowOf(page, "Export as CSV").click();
    await computer(page).click();
    await expect(tab(page, "resources")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(openRow(page)).toHaveText(/^Export as CSV/);
    // So it is after the rail, pressed on the place or on the session itself.
    for (const leavesFrom of ["the place", "the session"]) {
      if (leavesFrom === "the place") await computer(page).click();
      await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click();
      await expect(page.getByTestId("work-place"), leavesFrom).toHaveCount(0);
      await expect(openRow(page), leavesFrom).toHaveText(/^Export as CSV/);
    }
  });

  test("opens this computer once for a double click, as it was left, and hands Escape's focus to its row", async ({ page }) => {
    await openMonitorFour(page);
    await computer(page).dblclick();
    await tab(page, "timeline").click();
    await page.getByTestId("timeline-unit").getByRole("radio").nth(1).click();
    await expect.poll(() => query(page)).toContain("unit=memory");
    await page.getByTestId("timeline-as-table").focus();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-place")).toHaveCount(0);
    await expect(computer(page)).toBeFocused();
    await computer(page).click();
    await expect(tab(page, "timeline")).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => query(page)).toContain("unit=memory");
  });

  test("opens the session that was open again after another screen, and New task once that was chosen", async ({ page }) => {
    await openMonitorFour(page);
    const rail = (item: string) => page.getByTestId("app-nav-rail").getByTestId(`app-nav-rail-item-${item}`);
    const leaveAndReturn = async () => {
      await rail("changes").click();
      await expect(list(page)).toHaveCount(0);
      await rail("workStatus").click();
    };
    await elsewhereRowOf(page, "Export as CSV").click();
    for (let times = 0; times < 2; times += 1) {
      await leaveAndReturn();
      await expect(openRow(page)).toHaveText(/^Export as CSV/);
    }
    await page.getByTestId("work-new").click();
    await leaveAndReturn();
    await expect(openRow(page)).toHaveText("New task");
  });

  test("holds the list, the words in it and the name over the pane in one place whatever is opened", async ({ page }) => {
    await openMonitorFour(page);
    for (const width of [1040, 1512, 2400]) {
      await page.setViewportSize({ width, height: 900 });
      const at = () => page.evaluate(() => {
        const left = (selector: string) => Math.round(document.querySelector(selector)!.getBoundingClientRect().left * 2) / 2;
        const words = (testId: string) => {
          const range = document.createRange();
          range.selectNodeContents(document.createTreeWalker(document.querySelector(`[data-testid=${testId}]`)!, NodeFilter.SHOW_TEXT).nextNode()!);
          return Math.round(range.getBoundingClientRect().left * 2) / 2;
        };
        return { list: document.querySelector("[data-testid=work-list]")!.getBoundingClientRect().width, new: words("work-new"), trees: words("work-worktrees"), computer: words("work-computer"), name: left("header h2, [data-page-header] h2, main h2") };
      });
      await page.getByTestId("work-new").click();
      const before = await at();
      expect(before.trees, "one text edge down the list").toBe(before.computer);
      for (const view of VIEWS) {
        await openView(page, view);
        expect(await at(), `${view} at ${width}`).toEqual(before);
      }
    }
  });

  test("marks one session, carries it to the next place and lets it go", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    const entries = await historyLength(page);
    await sessionButton(page, "feat-export-csv").click();
    await expect(line(page, "feat-export-csv")).toHaveAttribute("data-marked", "true");
    await expect(page.locator("[data-marked]")).toHaveCount(1);
    // Nothing of the session itself is in the address: no pid, name or id.
    expect(query(page)).toMatch(/^\?view=worktrees&session=k\d+$/);
    const selected = query(page).split("&")[1];

    await sessionButton(page, "feat-chart-colors").click();
    await expect(line(page, "feat-chart-colors")).toHaveAttribute("data-marked", "true");
    expect(await historyLength(page), "selecting within a tab adds no step to Back").toBe(entries);
    await sessionButton(page, "feat-export-csv").click();

    await openView(page, "resources");
    expect(query(page)).toBe(`?view=resources&${selected}`);
    await expect(page.locator("[data-testid=monitor-programs-row][data-marked]")).toHaveCount(1);
    await expect(page.locator("[data-testid=monitor-programs-row][data-marked]")).toContainText("Export as CSV");
    await tab(page, "timeline").click();
    await expect(page.locator("[data-testid=timeline-watch][aria-current=true]")).toContainText("Export as CSV");
    await page.goBack();
    await page.goBack();
    await expect(line(page, "feat-export-csv")).toHaveAttribute("data-marked", "true");

    // Pressed again: nothing is selected, and the place stays. Escape goes back to the work, with the session open.
    await sessionButton(page, "feat-export-csv").click();
    await expect(page.locator("[data-marked]")).toHaveCount(0);
    expect(query(page)).toBe("?view=worktrees");
    await sessionButton(page, "feat-export-csv").click();
    await expect(page.locator("[data-marked]")).toHaveCount(1);
    await page.getByTestId("work-status-reads-open").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-status-session-list-panel")).toHaveCount(0);
    await expect(page.locator("[data-marked]"), "the open panel takes the first Escape").toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-place")).toHaveCount(0);
    await expect(openRow(page)).toHaveText(/^Export as CSV/);
  });

  test("shows who waits first in the list beside every place, says it once, and opens it with a press", async ({ page }) => {
    const four = await openMonitorFour(page);
    await expect(elsewhereRows(page)).toHaveCount(3);
    await expect(workRows(page)).toHaveCount(1);
    const spoken = page.getByRole("status").filter({ hasText: "Date format" });
    await expect(spoken).toHaveCount(1);
    await expect(spoken).toContainText("git push -u origin fix/date-format");
    await openView(page, "worktrees");
    await expect(workRows(page).first()).toContainText("Date format");
    await workRows(page).first().getByRole("button").first().click();
    await expect(page.getByTestId("work-elsewhere-stage").getByTestId("running-ask-command")).toHaveText("git push -u origin fix/date-format");
    expect(query(page)).toMatch(/^\?session=k\d+&task=new$/);
    await page.goBack();
    await expect(openRow(page)).toContainText("Worktrees");
    await page.mouse.move(700, 800);
    await setSessions(page, four.sessions.map((session) => ({ ...session, state: "working" as const })));
    await expect(workRows(page)).toHaveCount(0);
    await expect(elsewhereRows(page)).toHaveCount(4);
  });

  test("keeps each session's number away from the page, and starts over for another repository", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    await expect(sessionButton(page, "chore-lint-rules")).toHaveCount(1);
    await sessionButton(page, "chore-lint-rules").click();
    const kept = query(page);

    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-library").click();
    await expect(page.getByTestId("monitor-worktrees")).toHaveCount(0);
    await page.goBack();
    await expect(line(page, "chore-lint-rules")).toHaveAttribute("data-marked", "true");
    expect(query(page)).toBe(kept);

    // The picker answers another folder from now on.
    await page.evaluate((other) => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (command, args) => (command === "pick_source_directory" ? Promise.resolve(other) : invoke(command, args));
    }, `${REPO_ROOT}-two`);
    await page.getByTestId("work-new").click();
    await page.getByTestId("work-status-choose").click();
    await expect(page.getByTestId("work-new-task")).toBeVisible();
    expect(query(page)).toBe("?task=new");
    await openView(page, "worktrees");
    await sessionButton(page, "chore-lint-rules").click();
    expect(query(page), "a key is never given twice").not.toBe(kept);
  });
});

/** Four sessions under one load sample of this computer. */
const sampleWith = (load: LoadRead, mac: Partial<NonNullable<LoadRead["mac"]>>): LoadRead => ({
  ...load,
  mac: { memoryUsedBytes: 41 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 5.9, coreCount: 12, gpuPercent: 31, loadAverage1: 4.1, ...mac },
});

test.describe("This computer in the list", () => {
  failOnConsoleNoise();

  test("follows each sample as two shares, and marks the one that is overloaded", async ({ page }) => {
    // A change of verdict waits for six samples in a row, five seconds apart.
    test.slow();
    const four = await openMonitorFour(page);
    await expect(computer(page)).toContainText(/CPU \d+%\s*Memory \d+%/);
    await setLoad(page, sampleWith(four.load, { cpuCores: 11.6, loadAverage1: 34 }));
    const cpu = computer(page).getByText("CPU 97%");
    await expect(cpu).toBeVisible({ timeout: 15_000 });
    const inkOf = (text: RegExp) => computer(page).getByText(text).evaluate((words) => getComputedStyle(words).color);
    await expect.poll(async () => (await inkOf(/^CPU \d+%$/)) !== (await inkOf(/^Memory \d+%$/)), { message: "overloaded", timeout: 40_000 }).toBe(true);

    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(2);
    const asks = (await bridgeCalls(page)).sent.filter((sent) => sent.includes("sessionPids"));
    const last = JSON.parse(asks.at(-1)!) as { sessionPids: number[]; stepStartsMs?: Record<string, number> };
    expect(last.sessionPids.toSorted(), "every listed session's pid rides the ask").toEqual(Object.values(FOUR_PIDS).toSorted());
    expect(Object.keys(last.stepStartsMs ?? {}).map(Number).toSorted(), "with the start of each step still running").toEqual([FOUR_PIDS.csv, FOUR_PIDS.dates, FOUR_PIDS.colours]);
  });

  test("leaves with its switch and comes back with the next sample", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    await expect(computer(page)).toContainText("CPU 38%");
    const load = page.getByTestId("work-status-read-load");
    await page.getByTestId("work-status-reads-open").click();
    await expect(page.getByTestId("work-status-read-files").getByRole("radio"), "the file names read has no switch").toHaveCount(0);
    await load.getByRole("radio", { name: "Off" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
    await expect(computer(page)).toContainText("CPU, memory off");
    const samplesWhileOff = (await bridgeCalls(page)).loadSamples;
    await load.getByRole("radio", { name: "On" }).click();
    await expect(computer(page)).toContainText("CPU 38%");
    expect((await bridgeCalls(page)).loadSamples).toBeGreaterThan(samplesWhileOff);
  });
});
