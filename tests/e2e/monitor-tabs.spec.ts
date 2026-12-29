import { expect, test, type Page } from "@playwright/test";

import type { LoadRead } from "../../src/shared/lib/work-status/tauri-work-status";

import { ON_A_MAC } from "./browsers-of-each-system";
import { elsewhereRowOf, elsewhereRows, workRows } from "./work-screen-fixture";
import { FOUR_PIDS, REPO_ROOT, bridgeCalls, chooseOtherFolder, failOnConsoleNoise, openMonitorFour, openView, setLoad, setSessions } from "./work-status-bridge";

/**
 * Moving about in Work, with the bridge stubbed: the list never leaves; the worktrees open beside
 * it with a place in the address, and the panel of this computer rises over them from the bar at the
 * foot of the window. The address's rules are proven in `src/widgets/work-monitor/model/monitor-address.test.ts`.
 */

const GB = 1024 ** 3;
const query = (page: Page) => new URL(page.url()).search;
const historyLength = (page: Page) => page.evaluate(() => window.history.length);
const computer = (page: Page) => page.getByTestId("work-computer");
const trees = (page: Page) => page.getByTestId("work-worktrees");
const panel = (page: Page) => page.getByTestId("monitor-resources");
const place = (page: Page) => page.getByTestId("work-place");
const placeName = (page: Page, name: string) => page.getByRole("heading", { level: 2, name, exact: true });
const list = (page: Page) => page.getByTestId("work-list");
const line = (page: Page, id: string) => page.locator(`[data-testid="worktree-line"][data-worktree-id="${id}"]`);
const sessionButton = (page: Page, id: string) => line(page, id).getByRole("button");
/** The one row of the list that is open, by its first words. */
const openRow = (page: Page) => list(page).locator('[aria-current="true"]');

test.describe("Moving about in Work", () => {
  failOnConsoleNoise();

  test("keeps the list beside the worktrees, leaves them for the page of this computer, and walks back", async ({ page }) => {
    await openMonitorFour(page);
    await expect(openRow(page)).toHaveText(/^New task/);
    await openView(page, "worktrees");
    await expect(placeName(page, "Worktrees")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }), "the page is still Work").toHaveText("Work");
    expect(query(page)).toBe("?view=worktrees");
    await expect(openRow(page), "no row of the list is what is open").toHaveCount(0);
    await openView(page, "chart");
    await expect(page).toHaveURL(/\/this-computer\/\?view=chart$/);
    await expect(panel(page), "the page takes the panel's place").toHaveCount(0);
    await page.goBack();
    await expect(placeName(page, "Worktrees")).toBeVisible();
    await page.goBack();
    await expect(openRow(page)).toHaveText(/^New task/);
    await expect(place(page)).toHaveCount(0);
  });

  test("leaves the worktrees by any row, by the same press again, by its cross, by Escape and by the rail", async ({ page }) => {
    await openMonitorFour(page);
    const ways: [string, () => Promise<void>, string | RegExp][] = [
      ["a session", () => elsewhereRowOf(page, "Export as CSV").click(), /^Export as CSV/],
      ["the same press", () => trees(page).click(), /^Export as CSV/],
      ["the cross", () => page.getByTestId("work-place-close").click(), /^Export as CSV/],
      ["Escape", () => page.keyboard.press("Escape"), /^Export as CSV/],
      ["the rail", () => page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click(), /^Export as CSV/],
    ];
    for (const [way, leave, opens] of ways) {
      await openView(page, "worktrees");
      await leave();
      await expect(place(page), way).toHaveCount(0);
      await expect(openRow(page), way).toHaveText(opens);
      expect(new URLSearchParams(query(page)).get("view"), way).toBeNull();
    }
    // A session that was open is open again after one Escape, not lost behind a second one.
    await elsewhereRowOf(page, "Export as CSV").click();
    await openView(page, "worktrees");
    await page.keyboard.press("Escape");
    await expect(openRow(page)).toHaveText(/^Export as CSV/);
    // So it is after the rail, pressed on the place or on the session itself.
    for (const leavesFrom of ["the place", "the session"]) {
      if (leavesFrom === "the place") await openView(page, "worktrees");
      await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click();
      await expect(place(page), leavesFrom).toHaveCount(0);
      await expect(openRow(page), leavesFrom).toHaveText(/^Export as CSV/);
    }
  });

  test("raises this computer's panel over what is open without a step to Back, and lowers it by every way", async ({ page }) => {
    await openMonitorFour(page);
    await elsewhereRowOf(page, "Export as CSV").click();
    const [address, entries] = [query(page), await historyLength(page)];
    const ways: [string, () => Promise<void>][] = [
      ["the same press", () => computer(page).click()],
      ["Escape", () => page.keyboard.press("Escape")],
      ["a press beside it", () => page.mouse.click(700, 60)],
    ];
    for (const [way, lower] of ways) {
      await computer(page).dblclick();
      await expect(panel(page), `${way}: a double click opens it once`).toBeVisible();
      await expect(openRow(page), "what was open stays open").toHaveText(/^Export as CSV/);
      await lower();
      await expect(panel(page), way).toHaveCount(0);
      await expect(openRow(page), way).toHaveText(/^Export as CSV/);
      expect([query(page), await historyLength(page)], way).toEqual([address, entries]);
      if (way === "Escape") await expect(computer(page)).toBeFocused();
    }
    const box = async (testId: string) => (await page.getByTestId(testId).boundingBox())!;
    await computer(page).click();
    await expect(panel(page)).toHaveAttribute("data-surface-state", "entered");
    await expect.poll(async () => { const [raised, bar] = [await box("monitor-resources"), await box("status-bar")]; return Math.round(bar.y - raised.y - raised.height); }, "it stands on the bar").toBe(8);
  });

  test("raises the same panel over another screen, and lowers it when that is left", async ({ page }) => {
    await openMonitorFour(page);
    const rail = (item: string) => page.getByTestId("app-nav-rail").getByTestId(`app-nav-rail-item-${item}`);
    await rail("changes").click();
    await expect(list(page)).toHaveCount(0);
    await computer(page).click();
    await expect(panel(page).getByTestId("monitor-programs")).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/changes\//);
    await rail("workStatus").click();
    await expect(list(page)).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await rail("changes").click();
    await trees(page).click();
    await expect(placeName(page, "Worktrees")).toBeVisible();
  });

  test("opens the old address of Work's chart on the page of this computer", async ({ page }) => {
    await openMonitorFour(page);
    await page.goto("/en/work-status/?view=timeline&unit=memory&span=5");
    await expect(page).toHaveURL(/\/en\/this-computer\/\?view=chart&unit=memory&span=5$/);
  });

  test("opens the session that was open again after another screen, and the page for a new task once that was left", async ({ page }) => {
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
    await page.keyboard.press("Escape");
    await leaveAndReturn();
    await expect(openRow(page)).toHaveText(/^New task/);
  });

  test("holds the list and the words in it in one place whatever is opened, and the words of the bar too", async ({ page }) => {
    await openMonitorFour(page);
    for (const width of [1040, 1512, 2400]) {
      await page.setViewportSize({ width, height: 900 });
      const at = () => page.evaluate(() => {
        const words = (testId: string) => {
          const range = document.createRange();
          range.selectNodeContents(document.createTreeWalker(document.querySelector(`[data-testid=${testId}]`)!, NodeFilter.SHOW_TEXT).nextNode()!);
          return Math.round(range.getBoundingClientRect().left * 2) / 2;
        };
        return { list: document.querySelector("[data-testid=work-list]")!.getBoundingClientRect().width, new: words("work-new"), trees: words("work-worktrees"), computer: words("work-computer"), bar: document.querySelector("[data-testid=status-bar]")!.getBoundingClientRect().top };
      });
      await elsewhereRowOf(page, "Export as CSV").click();
      await expect(place(page), "the worktrees of the width before have closed").toHaveCount(0);
      const before = await at();
      await openView(page, "worktrees");
      expect(await at(), `worktrees at ${width}`).toEqual(before);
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
    expect(query(page), "the panel is no place of its own").toBe(`?view=worktrees&${selected}`);
    await expect(page.locator("[data-testid=monitor-programs-row][data-marked]")).toHaveCount(1);
    await expect(page.locator("[data-testid=monitor-programs-row][data-marked]")).toContainText("Export as CSV");
    await page.keyboard.press("Escape");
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
    await expect(placeName(page, "Worktrees")).toBeVisible();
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
    await chooseOtherFolder(page);
    await expect(page.getByTestId("work-project")).toBeVisible();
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

test.describe("This computer in the bar", () => {
  // On Linux the bar offers no switch, since turning it on would read nothing.
  test.use({ userAgent: ON_A_MAC });
  failOnConsoleNoise();

  test("follows each sample, says when memory is short, and asks for every listed session", async ({ page }) => {
    const four = await openMonitorFour(page);
    await expect(computer(page)).toContainText(/CPU\s*\d+%\s*Memory\s*\d+%/);
    const inkOf = (text: RegExp) => computer(page).getByText(text).evaluate((words) => getComputedStyle(words).color);
    const calm = await inkOf(/^64%$|^75%$/);
    await setLoad(page, sampleWith(four.load, { cpuCores: 11.6, loadAverage1: 34, pressure: "critical" }));
    await expect(computer(page)).toContainText(/CPU\s*97%/, { timeout: 15_000 });
    expect(await inkOf(/^64%$/), "macOS says that memory is short").not.toBe(calm);

    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(2);
    const asks = (await bridgeCalls(page)).sent.filter((sent) => sent.includes("sessionPids"));
    const last = JSON.parse(asks.at(-1)!) as { sessionPids: number[]; stepStartsMs?: Record<string, number> };
    expect(last.sessionPids.toSorted(), "every listed session's pid rides the ask").toEqual(Object.values(FOUR_PIDS).toSorted());
    expect(Object.keys(last.stepStartsMs ?? {}).map(Number).toSorted(), "with the start of each step still running").toEqual([FOUR_PIDS.csv, FOUR_PIDS.dates, FOUR_PIDS.colours]);
  });

  test("leaves with its switch and comes back with the next sample", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    await expect(computer(page)).toContainText(/CPU\s*38%/);
    const load = page.getByTestId("work-status-read-load");
    await page.getByTestId("work-status-reads-open").click();
    await expect(page.getByTestId("work-status-read-files").getByRole("radio"), "the file names read has no switch").toHaveCount(0);
    await load.getByRole("radio", { name: "Off" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
    await expect(computer(page)).toContainText("Reading is off");
    const samplesWhileOff = (await bridgeCalls(page)).loadSamples;
    await load.getByRole("radio", { name: "On" }).click();
    await expect(computer(page)).toContainText(/CPU\s*38%/);
    expect((await bridgeCalls(page)).loadSamples).toBeGreaterThan(samplesWhileOff);
  });
});

test.describe("This computer on the rail, which only a Mac has", () => {
  failOnConsoleNoise();
  test.use({ userAgent: ON_A_MAC });

  test("opens this computer from the rail on the view and the unit it was left on, and from the bar at a glance", async ({ page }) => {
    await openMonitorFour(page);
    // Beside a terminal the focus goes back to that instead.
    await elsewhereRowOf(page, "Export as CSV").click();
    await openView(page, "chart");
    await page.getByTestId("timeline-unit").getByRole("radio").nth(1).click();
    await expect.poll(() => query(page)).toContain("unit=memory");
    const rail = (item: string) => page.getByTestId("app-nav-rail").getByTestId(`app-nav-rail-item-${item}`);
    await rail("changes").click();
    await rail("thisComputer").click();
    await expect(page.getByTestId("timeline-unit").getByRole("radio", { checked: true })).toHaveText("Memory");
    await computer(page).click();
    await expect(page.getByTestId("computer-bar-cores")).toBeVisible();
    await expect(panel(page), "no panel over the page that says it all").toHaveCount(0);
    await rail("changes").click();
    await rail("thisComputer").click();
    await expect(page.getByTestId("computer-bar-gb")).toBeVisible();
  });
});
