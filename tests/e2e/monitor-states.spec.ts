import { expect, test, type Locator, type Page } from "@playwright/test";

import { ON_A_MAC, ON_LINUX_X64 } from "./browsers-of-each-system";
import { seedFirstRunSeen } from "./first-run-seed";
import { CALM, LOADED, TWELVE_LOADED, openPorts, openResources } from "./monitor-resources-fixture";
import { FIVE, TWELVE, monitorWorld, sessionOf, waitingSample, withSample, type SampleSession } from "./monitor-sessions-fixture";
import { failedLoad, openTimeline, passTime } from "./monitor-timeline-fixture";
import { elsewhereRowOf, elsewhereRows, inAtlas, openElsewhere, stoppedTaskOf, workRows } from "./work-screen-fixture";
import { REPO_ROOT, bridgeCalls, failOnConsoleNoise, installWorkStatusBridge, main, monitorFour, openView, openWorkStatus, setHidden, setLoad, setSessions, setTrail, type OpenOptions } from "./work-status-bridge";

/**
 * Every state of Work (`docs/specs/2026-12-22-work-monitor.md`, States), with the bridge
 * stubbed: with no repository there is no list, and with one a figure that was not read is a
 * word. Every answer to a stop is in `monitor-resources.spec.ts`.
 */

const NO_SOURCE = { kind: "unknown", why: "no-source" } as const;
/** This computer in the bar at the foot of the window, and what stands in place of its figures. */
const computer = (page: Page) => page.getByTestId("work-computer");
const stage = (page: Page) => page.getByTestId("work-status-stage");
/** Any figure at all, such as `0 / 12` or a port. */
const A_FIGURE = /\d/;

async function openFour(page: Page, options: OpenOptions = {}) {
  const four = monitorFour(Date.now());
  await openWorkStatus(page, four.rows, four.activity, { width: 1440, height: 900, sessions: four.sessions, load: four.load, pulse: four.pulse, ...options });
  return four;
}

/** Opens Monitor on invented sessions of the approved pictures' repository. */
async function openSamples(page: Page, samples: readonly SampleSession[], options: OpenOptions = {}) {
  const world = monitorWorld(Date.now(), samples);
  await openWorkStatus(page, world.rows, world.activity, { width: 1440, height: 900, sessions: world.sessions, load: CALM, ...options });
}

/** The agent opened beside Work's list. */
const opened = (page: Page) => page.getByTestId("work-elsewhere-stage");

test.describe("Monitor's states", () => {
  // Until the first answer the screen takes the system from the browser, and the computer drawn here is a Mac.
  test.use({ userAgent: ON_A_MAC });
  failOnConsoleNoise();

  test("no folder: the choice alone, with no list", async ({ page }) => {
    await seedFirstRunSeen(page);
    await installWorkStatusBridge(page, [main]);
    await page.goto("/en/work-status/");
    await expect(stage(page)).toHaveAttribute("data-work-status-state", "choose");
    await expect(page.getByTestId("work-list")).toHaveCount(0);
  });

  for (const [status, action] of [
    ["ungranted", "work-status-choose"],
    ["unreadable", "work-status-choose"],
    ["git-refused", "work-status-read-again"],
    ["git-missing", null],
  ] as const) {
    test(`${status}: its stage and way on, with no list`, async ({ page }) => {
      await openFour(page, { readStatus: status });
      await expect(stage(page)).toHaveAttribute("data-work-status-state", status);
      await expect(page.getByTestId("work-list")).toHaveCount(0);
      if (action) await expect(page.getByTestId(action)).toBeVisible();
    });
  }

  test("a folder that is no repository starts no task, says why, and has its terminal", async ({ page }) => {
    await openFour(page, { readStatus: "not-repository" });
    await expect(page.getByTestId("work-new-task").getByRole("alert")).toBeVisible();
    await expect(page.getByTestId("work-box-start")).toBeDisabled();
    await expect(page.getByTestId("work-project").getByRole("textbox")).toBeAttached();
  });

  test("a folder that is no repository still tells of this computer beside the tasks", async ({ page }) => {
    const nowMs = Date.now();
    const works = inAtlas(FIVE[0]!);
    const world = monitorWorld(nowMs, [works]);
    await openWorkStatus(page, world.rows, world.activity, { readStatus: "not-repository", sessions: world.sessions, load: monitorFour(nowMs).load, tasks: [stoppedTaskOf(nowMs, works)] });
    await expect(page.getByTestId("work-computer")).toContainText(/CPU\s*\d+%/);
    await openView(page, "resources");
    await expect(page.getByTestId("monitor-resources")).toContainText("Memory");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("monitor-resources")).toHaveCount(0);
    await openView(page, "chart");
    await expect(page.getByTestId("timeline-chart")).toBeVisible();
  });

  test("reading another folder: this computer goes on being told, and the worktrees say they are read", async ({ page }) => {
    await openFour(page, { readStatus: "not-repository" });
    await expect(computer(page)).toContainText(A_FIGURE);
    await expect(page.getByTestId("new-worktree-pick-folder")).toBeVisible();
    // A folder is chosen in place of the one no task can start in, and its first read has not answered.
    await page.evaluate((other) => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (command, args) => {
        if (command === "pick_source_directory") return Promise.resolve(other);
        return /^work_status_(read|load)$/.test(command) ? new Promise(() => {}) : invoke(command, args);
      };
    }, `${REPO_ROOT}-two`);
    await page.getByTestId("new-worktree-pick-folder").click();
    await expect(page.locator("main#main")).toHaveAttribute("aria-busy", "true");
    await expect(computer(page)).toContainText(A_FIGURE);
    await openView(page, "worktrees");
    await expect(page.getByTestId("board-bare")).toHaveText("Reading");
  });

  test("a failed read: words, and the figures return with the next sample", async ({ page }) => {
    const four = await openFour(page, { load: failedLoad });
    await expect(computer(page)).toHaveText("This computerNot read");
    await setLoad(page, four.load);
    await expect(computer(page)).toContainText(/CPU\s*38%/, { timeout: 15_000 });
  });

  test("a sample without ports: only the ports say so", async ({ page }) => {
    const { load } = monitorFour(Date.now());
    await openFour(page, { view: "resources", load: { ...load, ports: null } });
    await expect(computer(page)).toContainText(/Memory\s*75%/);
    await openPorts(page);
    await expect(page.getByTestId("monitor-resources")).toContainText("Ports not read");
  });

  test("the session list off: the page says so and the figures stand", async ({ page }) => {
    await openFour(page, { view: "worktrees" });
    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-session-list").getByRole("radio", { name: "Off" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-status-session-list")).toHaveText("Session status off");
    await expect(computer(page)).toContainText(/CPU\s*38%/);
  });

  test("hidden, then back: the last figures stay until the next", async ({ page }) => {
    const four = await openFour(page, { view: "worktrees" });
    await expect(computer(page)).toContainText(/CPU\s*38%/);
    await setHidden(page, true);
    await page.evaluate(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 3 * 60_000;
    });
    // Rust answers nothing while it starts its first sample again.
    await setLoad(page, null);
    await setHidden(page, false);
    await expect(computer(page)).toContainText(/CPU\s*38%/);
    await setLoad(page, { ...four.load, mac: { ...four.load.mac!, cpuCores: 6 } });
    await expect(computer(page)).toContainText(/CPU\s*50%/, { timeout: 20_000 });
  });

  test("worktrees: what each is at, and what Git did not answer is not called unchanged", async ({ page }) => {
    const { rows, activity } = monitorFour(Date.now());
    const unread = { ...activity["feat-chart-colors"], uncommitted: null as unknown as number };
    await openFour(page, { view: "worktrees" });
    const line = (id: string) => page.locator(`[data-testid="board-row"][data-worktree-id="${id}"]`);
    await expect(line("fix-date-format")).toHaveAttribute("data-now", "waits");
    await expect(line("feat-chart-colors")).toContainText("building");
    await expect(line("chore-lint-rules")).toContainText("2 commits");
    await expect(page.getByTestId("work-status-cleanup"), "branches alone may still be merged").toHaveText("Clean up worktrees");

    await page.goto("about:blank");
    await openWorkStatus(page, rows.map((each) => ({ ...each, agentProcesses: [], ...(each.id === "feat-chart-colors" ? { ahead: 0, standing: "noCommits" as const } : {}) })), { ...activity, "feat-chart-colors": unread }, { width: 1440, height: 900, view: "worktrees" });
    await expect(line("feat-export-csv")).toContainText("2 commits, 2 files not committed");
    await expect(page.getByTestId("board-group-left").locator('[data-worktree-id="feat-chart-colors"]')).toHaveAttribute("data-now", "unread");
  });

  test("only the main checkout: one line says so, with the way to begin", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { width: 1440, height: 900, view: "worktrees" });
    await expect(page.getByTestId("board-bare")).toContainText("There are no worktrees now");
    await expect(page.getByTestId("work-status-cleanup")).toHaveCount(0);
    await page.getByTestId("board-new").click();
    await expect(page.getByTestId("work-place")).toHaveCount(0);
  });

  test("Windows: opens on a terminal, Worktrees is whole, and this computer says what is not read", async ({ page }) => {
    const { rows } = monitorFour(Date.now());
    await openFour(page, { agentProcessesRead: NO_SOURCE, load: NO_SOURCE, pulse: null });
    await expect(page.getByTestId("work-project").getByTestId("work-terminal")).toBeVisible();
    await openView(page, "worktrees");
    await expect(page.getByTestId("board-row"), "the main checkout holds nothing").toHaveCount(rows.length - 1);
    await expect(computer(page)).toHaveText("This computerNot read");
    await openView(page, "resources");
    await expect(page.getByTestId("monitor-platform")).toContainText("On Windows, Atlas reads worktrees only");
    await expect(page.getByTestId("monitor-see-all"), "no page of a computer that is not read").toHaveCount(0);
  });

  for (const loadRead of ["on", "off"] as const) {
    test(`Linux with load switched ${loadRead}: nothing leads to a computer that is not read, and Worktrees is whole`, async ({ page }) => {
      if (loadRead === "off") await page.addInitScript((userAgent) => {
        localStorage.setItem("atlas.workStatus.loadRead", "off");
        Object.defineProperty(navigator, "userAgent", { get: () => userAgent });
      }, ON_LINUX_X64);
      const { rows } = monitorFour(Date.now());
      await openFour(page, { system: "linux", load: NO_SOURCE, pulse: null });
      await expect(page.getByTestId("work-worktrees")).toBeVisible();
      await expect(computer(page)).toHaveCount(0);
      await openView(page, "worktrees");
      await expect(page.getByTestId("monitor-platform")).toHaveCount(0);
      await expect(page.getByTestId("board-row"), "the main checkout holds nothing").toHaveCount(rows.length - 1);
      await expect.poll(async () => (await bridgeCalls(page)).loadSamples, { message: "a system without load is asked once at most" }).toBe(loadRead === "on" ? 1 : 0);
    });
  }

  test("first minute: the figures come with a sample, and the chart says when it began", async ({ page }) => {
    await openTimeline(page, { recordedS: 30 });
    await expect(computer(page)).toContainText(A_FIGURE);
    await expect(page.getByTestId("computer-bar-cores")).toContainText("14.4 / 18 cores");
    await expect(page.getByTestId("timeline-chart")).toContainText("Recorded from 09:3");
    await expect(page.getByTestId("timeline-time")).toHaveText([/^\d\d:\d\d$/, /^\d\d:\d\d$/, /^\d\d:\d\d$/, "now"]);
  });

  test("hidden over ten seconds: the chart shows the gap, and the steps go", async ({ page }) => {
    await openTimeline(page, { width: 1920, height: 1050, recordedS: 600, hidden: [560, 290] });
    await expect(page.getByTestId("timeline-chart")).toContainText("Not recorded while this screen was closed");
    await expect(page.getByTestId("computer-lane-block").first()).toBeVisible();

    const nowMs = await page.evaluate(() => Date.now());
    await setHidden(page, true);
    // The read that comes back holds the last minute only.
    await setTrail(page, { serial: 9, whole: true, gone: [], hands: FIVE.map(({ pid }) => ({ pid, subagent: null, knownSinceMs: nowMs, firstSeq: 0, steps: [] })) });
    await page.clock.runFor(11_000);
    await setHidden(page, false);
    await page.clock.runFor(2_000);
    await expect(page.getByTestId("computer-lane-block")).toHaveCount(0);
  });

  test("no session: Work is a terminal in the project and lists no agent", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { width: 1440, height: 900, sessions: [], load: { ...CALM, sessions: {}, ports: [] } });
    await expect(page.getByTestId("work-project").getByTestId("work-terminal")).toBeVisible();
    await expect(page.getByTestId("work-elsewhere")).toHaveCount(0);
    await expect(workRows(page)).toHaveCount(0);
  });

  test("no session: this computer on its own", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { view: "chart", width: 1440, height: 900, sessions: [], load: { ...CALM, sessions: {}, ports: [] } });
    await expect(computer(page)).toContainText(A_FIGURE);
    await expect(page.getByTestId("computer-sessions")).toContainText("No session is open");
    await expect(page.getByTestId("computer-open-work")).toBeVisible();
    await openView(page, "resources");
    await expect(page.locator("[data-testid=monitor-programs-row][data-session]")).toHaveCount(0);
    await expect(page.getByTestId("monitor-programs")).toContainText("Used by");
  });

  test("twelve sessions: Work lists each in a list that scrolls over the bar, and opens one with every subagent", async ({ page }) => {
    await openSamples(page, TWELVE, { load: TWELVE_LOADED });
    await expect(elsewhereRows(page)).toHaveCount(12);
    const foot = () => computer(page).evaluate((row) => Math.round(row.getBoundingClientRect().bottom));
    const before = await foot();
    await elsewhereRows(page).last().scrollIntoViewIfNeeded();
    await expect(elsewhereRows(page).last()).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("work-new")).toBeInViewport({ ratio: 1 });
    expect(await foot(), "the bar stays where it is").toBe(before);
    await openElsewhere(page, "Move the layout to Rust");
    await expect(opened(page).getByTestId("monitor-subagent")).toHaveCount(8);
  });

  test("twelve sessions: this computer gives each a row, and scrolls", async ({ page }) => {
    await openSamples(page, TWELVE, { view: "chart", load: TWELVE_LOADED });
    await page.setViewportSize({ width: 1440, height: 420 });
    await expect(page.getByTestId("computer-session")).toHaveCount(12);
    expect(await page.getByTestId("computer-list").evaluate((list) => {
      list.scrollTop = 9_999;
      return list.scrollTop > 0 && list.scrollHeight > list.clientHeight;
    })).toBe(true);
  });

  test("waiting: each with its command on Work, the longest first, and still there beside every place", async ({ page }) => {
    await openSamples(page, waitingSample(waitingSample(FIVE, 503, ["git", "push"], 300), 504, ["pnpm", "build"], 60));
    await expect(workRows(page)).toHaveCount(2);
    for (const [at, name, command] of [[0, "Rebuilt review screen", "git push"], [1, "Panel redesign", "pnpm build"]] as const) {
      await expect(workRows(page).nth(at)).toContainText(name);
      await expect(workRows(page).nth(at).getByTestId("work-asked-command")).toHaveText(command);
    }
    await expect(elsewhereRows(page)).toHaveCount(3);
    await openView(page, "resources");
    await expect(workRows(page).first()).toContainText("Rebuilt review screen");
    await openView(page, "worktrees");
    const asks = page.getByTestId("board-group-asks").getByTestId("board-row");
    await expect(asks).toHaveCount(2);
    await expect(asks.first()).toContainText("Rebuilt review screen");
  });

  test("failed, quiet and finished: each row says which, and for how long", async ({ page }) => {
    const failed = withSample(FIVE, 502, { state: "failed", subagents: [], steps: [{ words: ["pnpm", "test"], kind: "test", startedAgoS: 400, endedAgoS: 240, failed: true }] });
    const quiet = withSample(failed, 503, { subagents: [], steps: [{ words: ["sleep", "3600"], startedAgoS: 1_200, endedAgoS: null }] });
    await openSamples(page, withSample(quiet, 505, { state: "replied" }));
    await expect(elsewhereRowOf(page, "A long session name")).toContainText("failed · 4 min ago");
    await expect(elsewhereRowOf(page, "Rebuilt review screen")).toContainText("quiet");
    await expect(elsewhereRowOf(page, "Read the session list")).toContainText("answered 4 min ago");
    await openElsewhere(page, "Read the session list");
    await expect(page.getByTestId("work-left")).toContainText("3 files aren’t committed");
  });

  test("loaded, then overloaded: Resources names the cause, and red comes only with the second", async ({ page }) => {
    // A change of verdict waits for six samples in a row, five seconds apart.
    test.slow();
    await openResources(page, { ...LOADED, mac: { ...LOADED.mac!, cpuCores: 16.6 } });
    const share = (percent: number) => computer(page).getByText(`${percent}%`, { exact: true });
    const inkOf = (words: Locator) => words.evaluate((element) => getComputedStyle(element).color);
    await expect(share(92)).toBeVisible();
    await expect(page.getByTestId("monitor-cause")).toHaveText("16.6 of 18 cores in use");
    const calm = await inkOf(page.getByTestId("monitor-cause"));
    await setLoad(page, { ...LOADED, mac: { ...LOADED.mac!, cpuCores: 17.8, loadAverage1: 58} });
    await expect(share(99)).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("monitor-cause")).toHaveText("Work for 3.2 times its cores over the last minute", { timeout: 40_000 });
    await expect.poll(() => inkOf(page.getByTestId("monitor-cause")), { timeout: 40_000 }).not.toBe(calm);
  });

  test("load off, then failed: the lanes stay, and nothing reads as zero", async ({ page }) => {
    await openTimeline(page, { recordedS: 60 });
    await passTime(page, 5, 0, () => failedLoad);
    await expect(page.getByTestId("computer-overview")).toContainText("Atlas could not read this computer's load just now and tries again in 5 seconds.");
    await openView(page, "worktrees");
    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-load").getByRole("radio", { name: "Off" }).click();
    await page.keyboard.press("Escape");
    await expect(computer(page)).toContainText("Reading is off");
    await openView(page, "chart");
    await expect(page.getByTestId("computer-lane").first()).toBeVisible();
    await expect(page.getByTestId("computer-figure")).toHaveCount(0);
    await expect(page.getByTestId("computer-off")).toContainText("Atlas does not read memory, CPU, GPU or ports.");
    await openView(page, "resources");
    await expect(page.getByTestId("monitor-resources")).toContainText("Atlas does not read memory, CPU, GPU or ports.");
    await expect(page.getByTestId("monitor-load-turn-on")).toBeVisible();
  });

  test("steps off: this computer keeps its chart and says nothing of steps", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.stepsRead", "off"));
    await openSamples(page, FIVE, { view: "chart" });
    await expect(page.getByTestId("timeline-chart")).toBeVisible();
    await expect(page.getByTestId("computer-lane-block")).toHaveCount(0);
    await expect(page.getByTestId("computer-lane-failure")).toHaveCount(0);
  });

  test("session status off: the agents stay by their worktree, with no wait, and its switch brings the wait back", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.sessionListRead", "off"));
    await openSamples(page, waitingSample(FIVE, 503, ["git", "push"], 300));
    await expect(elsewhereRows(page)).toHaveCount(5);
    await expect(elsewhereRowOf(page, "feat/rebuilt-review")).toBeVisible();
    await expect(elsewhereRowOf(page, "Rebuilt review screen")).toHaveCount(0);
    await expect(workRows(page)).toHaveCount(0);

    await openView(page, "worktrees");
    await expect(page.getByTestId("work-status-session-list")).toHaveText("Session status off");
    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-session-list").getByRole("radio", { name: "On" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("board-group-asks").getByTestId("board-row")).toContainText("Rebuilt review screen", { timeout: 15_000 });
    await page.getByTestId("board-group-asks").getByTestId("board-row").click();
    await expect(page.getByTestId("board-ask").getByTestId("running-ask-command")).toHaveText("git push");
  });

  test("Linux: the agents stand on Work by their branch, and none is said to wait", async ({ page }) => {
    // Claude Code's own list is never read there, so what an agent does or asks is not known.
    await openFour(page, { system: "linux", load: NO_SOURCE, pulse: null, sessions: [], sessionsRead: "unsupported" });
    await expect(elsewhereRows(page)).toHaveCount(4);
    for (const branch of ["feat/export-csv", "fix/date-format", "feat/chart-colors", "chore/lint-rules"]) await expect(elsewhereRowOf(page, branch)).toBeVisible();
    await expect(page.getByTestId("work-elsewhere")).not.toContainText("Needs you");
    await expect(workRows(page)).toHaveCount(0);
  });

  test("another session list answer: a session that stops waiting goes back among the others", async ({ page }) => {
    const waiting = waitingSample(FIVE, 503, ["git", "push"], 300);
    await openSamples(page, waiting);
    await expect(workRows(page)).toHaveCount(1);
    await setSessions(page, FIVE.map((sample) => sessionOf(Date.now(), sample)));
    await expect(workRows(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(elsewhereRows(page)).toHaveCount(5);
  });
});
