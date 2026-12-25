import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "./first-run-seed";
import { HUGE, SMALL, layOut, lightsOf, pathsOf } from "./monitor-field-fixture";
import { CALM, LOADED, TWELVE_LOADED, openResources } from "./monitor-resources-fixture";
import { FIVE, TWELVE, monitorWorld, sessionOf, waitingSample, withSample, type SampleSession } from "./monitor-sessions-fixture";
import { failedLoad, loadAt, openTimeline, passTime } from "./monitor-timeline-fixture";
import { elsewhereRowOf, openElsewhere, workRows } from "./work-screen-fixture";
import { REPO_ROOT, askedOf, bridgeCalls, failOnConsoleNoise, installWorkStatusBridge, main, monitorFour, openView, openWorkStatus, setField, setHidden, setLights, setLoad, setSessions, setTrail, type OpenOptions } from "./work-status-bridge";

/**
 * Every state of Monitor's frame (`docs/specs/2026-12-22-work-monitor.md`, States), with the bridge
 * stubbed: with no repository there is no toolbar, and with one a figure that was not read is a
 * word. The largest repository's dots are measured in `src-tauri/crates/worktree-files/src/field`, and every
 * answer to a stop in `monitor-resources.spec.ts`.
 */

const NO_SOURCE = { kind: "unknown", why: "no-source" } as const;
const vitals = (page: Page) => page.getByTestId("monitor-vitals");
const stage = (page: Page) => page.getByTestId("work-status-stage");
const toolbar = (page: Page) => page.locator("[data-page-toolbar]");
const tab = (page: Page, key: string) => page.getByTestId(`monitor-tab-${key}`);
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

/** Lays `paths` out in the field's area and answers with it, once shown again. */
async function drawField(page: Page, paths: readonly string[], generation = 70, leftOut: string[] = []) {
  const area = await page.getByTestId("field-area").evaluate((box: HTMLElement) => ({ width: box.offsetWidth, height: box.offsetHeight }));
  const laid = layOut(paths, area.width, area.height, generation);
  await setField(page, { ...laid.read, leftOut }, Object.fromEntries(laid.namesOf));
  await readAgain(page);
  await expect(page.getByTestId("field")).toHaveAttribute("data-generation", String(generation));
  return laid;
}

async function readAgain(page: Page) {
  await setHidden(page, true);
  await setHidden(page, false);
}

const rows = (page: Page) => page.getByTestId("monitor-row");
const rowOf = (page: Page, name: string) => rows(page).filter({ hasText: name });
/** The agent opened beside Work's list. */
const opened = (page: Page) => page.getByTestId("work-elsewhere-stage").getByTestId("monitor-row");
const scrolls = (page: Page, testId: string) => page.getByTestId(testId).evaluate((list) => {
  list.scrollTop = 9_999;
  return list.scrollTop > 0 && list.scrollHeight > list.clientHeight;
});
const pill = (page: Page) => page.getByTestId("monitor-waiting-pill");

test.describe("Monitor's states", () => {
  failOnConsoleNoise();

  test("no folder: the choice alone, with no toolbar", async ({ page }) => {
    await seedFirstRunSeen(page);
    await installWorkStatusBridge(page, [main]);
    await page.goto("/en/work-status/");
    await expect(stage(page)).toHaveAttribute("data-work-status-state", "choose");
    await expect(toolbar(page)).toHaveCount(0);
  });

  for (const [status, action] of [
    ["ungranted", "work-status-choose"],
    ["unreadable", "work-status-choose"],
    ["not-repository", "work-status-choose"],
    ["git-refused", "work-status-read-again"],
    ["git-missing", null],
  ] as const) {
    test(`${status}: its stage and way on, with no toolbar`, async ({ page }) => {
      await openFour(page, { readStatus: status });
      await expect(stage(page)).toHaveAttribute("data-work-status-state", status);
      await expect(toolbar(page)).toHaveCount(0);
      if (action) await expect(page.getByTestId(action)).toBeVisible();
    });
  }

  test("reading: the labels stand without a figure", async ({ page }) => {
    await openFour(page, { view: "worktrees" });
    await expect(vitals(page)).toContainText(A_FIGURE);
    // Another folder is chosen and its first read has not answered.
    await page.evaluate((other) => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (command, args) => {
        if (command === "pick_source_directory") return Promise.resolve(other);
        return /^work_status_(read|load)$/.test(command) ? new Promise(() => {}) : invoke(command, args);
      };
    }, `${REPO_ROOT}-two`);
    await page.getByTestId("work-status-choose").click();
    // Another folder begins at Work.
    await expect(page.getByTestId("work-list")).toBeVisible();
    await page.getByTestId("work-computer").click();
    await expect(vitals(page)).toHaveText("CPUMemoryPorts");
    await expect(page.locator("main#main")).toHaveAttribute("aria-busy", "true");
    await tab(page, "worktrees").click();
    await expect(page.getByTestId("monitor-worktrees")).toHaveText("Reading");
  });

  test("a failed read: words, one spoken line, and the figures return with the next sample", async ({ page }) => {
    const four = await openFour(page, { view: "worktrees", load: failedLoad });
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    await setLoad(page, four.load);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(/4\.5\s*\/\s*12/, { timeout: 15_000 });
  });

  test("a sample without ports: only the ports say so", async ({ page }) => {
    const { load } = monitorFour(Date.now());
    await openFour(page, { view: "worktrees", load: { ...load, ports: null } });
    await expect(vitals(page).locator('[data-vital="ports"]')).toHaveText("Ports not read");
    await expect(vitals(page).locator('[data-vital="memory"]')).toContainText(/24\s*\/\s*32/);
  });

  test("no port: a read zero is a figure", async ({ page }) => {
    const { load } = monitorFour(Date.now());
    await openFour(page, { view: "worktrees", load: { ...load, ports: [] } });
    await expect(vitals(page).getByRole("button", { name: "Ports 0" })).toBeVisible();
  });

  test("the session list off: the page says so and the figures stand", async ({ page }) => {
    await openFour(page, { view: "worktrees" });
    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-session-list").getByRole("radio", { name: "Off" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-status-session-list")).toHaveText("Session status off");
    await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(/4\.5\s*\/\s*12/);
  });

  test("hidden, then back: the last figures stay with their age and the ports go", async ({ page }) => {
    const four = await openFour(page, { view: "worktrees" });
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "read");
    await setHidden(page, true);
    await page.evaluate(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 3 * 60_000;
    });
    // Rust answers nothing while it starts its first sample again.
    await setLoad(page, null);
    await setHidden(page, false);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "old");
    await expect(vitals(page).getByTestId("monitor-vitals-age")).toHaveText("3 min ago");
    await expect(vitals(page).locator('[data-vital="ports"]')).toHaveCount(0);
    await setLoad(page, four.load);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "read", { timeout: 15_000 });
    await expect(vitals(page).locator('[data-vital="ports"]')).toContainText(":3000");
  });

  test("worktrees: what is left in each, and what Git did not answer is not called unchanged", async ({ page }) => {
    const { rows, activity } = monitorFour(Date.now());
    const unread = { ...activity["feat-chart-colors"], uncommitted: null as unknown as number };
    await openFour(page, { view: "worktrees" });
    const line = (id: string) => page.locator(`[data-testid="worktree-line"][data-worktree-id="${id}"]`);
    await expect(line("feat-export-csv")).toHaveAttribute("data-left", "files");
    await expect(line("feat-export-csv")).toContainText("2 not committed");
    await expect(line("feat-export-csv"), "files left do not hide the last commit").toContainText("last commit 15 min ago");
    await expect(line("feat-export-csv"), "the same time as on Work").toContainText(/running (\d+ s|1 min)/);
    await expect(line("feat-export-csv").getByTestId("worktree-files")).toHaveAttribute("data-shown", "2");
    await expect(line("chore-lint-rules")).toContainText("2 commits, not merged");
    await expect(page.getByTestId("work-status-cleanup"), "branches alone may still be merged").toHaveText("Clean up merged");

    await page.goto("about:blank");
    await openWorkStatus(page, rows, { ...activity, "feat-chart-colors": unread }, { width: 1440, height: 900, view: "worktrees" });
    await expect(page.getByTestId("worktree-group-unfinished").locator('[data-worktree-id="feat-chart-colors"]')).toContainText("Not read");
  });

  test("only the main checkout: one line says so", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { width: 1440, height: 900, view: "worktrees" });
    await expect(page.getByTestId("monitor-only-main")).toHaveText("Only the main checkout is here");
    await expect(page.getByTestId("work-status-cleanup")).toHaveCount(0);
  });

  test("Windows: opens on Worktrees, and the other tabs say what is not read", async ({ page }) => {
    const { rows } = monitorFour(Date.now());
    await openFour(page, { agentProcessesRead: NO_SOURCE, load: NO_SOURCE, pulse: null });
    await expect(tab(page, "worktrees")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("worktree-line")).toHaveCount(rows.length);
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    for (const key of ["sessions", "timeline", "resources"]) {
      await tab(page, key).click();
      await expect(page.getByTestId("monitor-platform")).toContainText("On Windows, Atlas reads worktrees only");
    }
  });

  test("Linux: Timeline and Resources say what is not read, and Worktrees is whole", async ({ page }) => {
    const { rows } = monitorFour(Date.now());
    await openFour(page, { system: "linux", load: NO_SOURCE, pulse: null });
    await openView(page, "worktrees");
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    expect(await vitals(page).textContent()).not.toMatch(A_FIGURE);
    for (const key of ["timeline", "resources"]) {
      await tab(page, key).click();
      await expect(page.getByTestId("monitor-platform")).toContainText("On Linux, Atlas reads which agent works in which worktree");
    }
    await tab(page, "worktrees").click();
    await expect(page.getByTestId("monitor-platform")).toHaveCount(0);
    await expect(page.getByTestId("worktree-line")).toHaveCount(rows.length);
    await expect.poll(async () => (await bridgeCalls(page)).loadSamples, { message: "a system without load is asked once" }).toBe(1);
  });

  test("Linux with load switched off: still says what Atlas reads there, never that turning it on would help", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.loadRead", "off"));
    await openFour(page, { system: "linux", load: NO_SOURCE, pulse: null });
    await expect(page.getByTestId("work-computer")).toContainText("CPU, memory not read");
    await openView(page, "worktrees");
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    for (const key of ["timeline", "resources"]) {
      await tab(page, key).click();
      await expect(page.getByTestId("monitor-platform")).toContainText("On Linux, Atlas reads which agent works in which worktree");
    }
    expect((await bridgeCalls(page)).loadSamples).toBe(0);
  });

  test("first minute: the figures come with a sample, and Timeline begins at the first", async ({ page }) => {
    await openTimeline(page, { recordedS: 30 });
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "read");
    await expect(page.getByTestId("timeline-now")).toBeVisible();
    await expect(page.getByTestId("timeline-time")).toHaveText([/^\d\d:\d\d:\d\d$/, /^\d\d:\d\d:\d\d$/, /^\d\d:\d\d:\d\d$/]);
  });

  test("hidden over ten seconds: Timeline shows the gap, and the steps go", async ({ page }) => {
    await openTimeline(page, { recordedS: 600, hidden: [420, 290] });
    await expect(page.getByTestId("timeline-plot")).toContainText("Not recorded while this screen was closed");
    await expect(page.getByTestId("timeline-band").first()).toBeVisible();

    const nowMs = await page.evaluate(() => Date.now());
    await setHidden(page, true);
    // The read that comes back holds the last minute only.
    await setTrail(page, { serial: 9, whole: true, gone: [], hands: FIVE.map(({ pid }) => ({ pid, subagent: null, knownSinceMs: nowMs, firstSeq: 0, steps: [] })) });
    await page.clock.runFor(11_000);
    await setHidden(page, false);
    await page.clock.runFor(2_000);
    await expect(page.getByTestId("timeline-band")).toHaveCount(0);
  });

  test("no session: how to start one and what is left behind, without the field", async ({ page }) => {
    const changed = { path: "src/export/rows.ts", changedAt: 1, isNew: false };
    const deep = { path: `src/${"nested/".repeat(20)}rows.ts`, changedAt: 2, isNew: false };
    const korean = { path: `문서/${"아주 깊은 폴더/".repeat(12)}환불 정책.md`, changedAt: 3, isNew: false };
    const longName = { path: `src/${"a-very-long-name-".repeat(12)}settings.tsx`, changedAt: 4, isNew: false };
    const left = { main: { commits: [], uncommitted: 4, latestFile: changed.path, onBase: true, files: [changed, deep, korean, longName] } };
    await openWorkStatus(page, [main], left, { width: 1440, height: 900, sessions: [], load: { ...CALM, sessions: {}, ports: [] } });
    await expect(page.getByTestId("monitor-nobody-lead")).toContainText("No agent is working in this folder now");
    await expect(page.getByTestId("monitor-start-command")).toContainText("cd ~/repo && claude");
    await expect(page.getByTestId("monitor-file-left").filter({ hasText: changed.path })).toBeVisible();
    const rowOf = ({ path }: { path: string }) => page.getByTestId("monitor-file-left").filter({ hasText: path }).evaluate((row) => {
      const at = (id: string) => row.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      const cut = (box: Element) => box.scrollWidth > box.clientWidth;
      const [folder, name] = [at("monitor-file-folder"), at("monitor-file-name")];
      const end = name.lastElementChild!;
      return {
        startsAt: folder.getBoundingClientRect().left,
        folderCut: cut(folder),
        nameCut: [...name.children].some(cut),
        kept: end.textContent,
        endInside: end.getBoundingClientRect().right <= folder.parentElement!.getBoundingClientRect().right + 0.5,
      };
    });
    const whole = await rowOf(changed);
    expect(whole).toMatchObject({ folderCut: false, nameCut: false });
    for (const file of [deep, korean]) {
      expect(await rowOf(file), file.path).toMatchObject({ startsAt: whole.startsAt, folderCut: true, nameCut: false, endInside: true });
    }
    expect(await rowOf(longName)).toMatchObject({ startsAt: whole.startsAt, nameCut: true, kept: "settings.tsx", endInside: true });
    await expect(page.getByTestId("field-area")).toHaveCount(0);
    expect(await askedOf(page, "work_status_field")).toHaveLength(0);
  });

  test("no session: Work offers a new task and lists no agent", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { width: 1440, height: 900, sessions: [], load: { ...CALM, sessions: {}, ports: [] } });
    await expect(page.getByTestId("work-new-task").getByTestId("work-box-text")).toBeVisible();
    await expect(page.getByTestId("work-elsewhere")).toHaveCount(0);
    await expect(workRows(page)).toHaveCount(0);
  });

  test("no session: this computer on its own", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { view: "timeline", width: 1440, height: 900, sessions: [], load: { ...CALM, sessions: {}, ports: [] } });
    await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(A_FIGURE);
    await expect(page.getByTestId("timeline-watch")).toHaveCount(1);
    await tab(page, "resources").click();
    await expect(page.locator("[data-testid=monitor-programs-row][data-session]")).toHaveCount(0);
    await expect(page.getByTestId("monitor-programs")).toContainText("Programs outside sessions");
  });

  test("one session: opened already, and choosing it changes nothing on the field", async ({ page }) => {
    await openSamples(page, FIVE.slice(0, 1));
    await expect(page.getByTestId("monitor-opened")).toBeVisible();
    const laid = await drawField(page, pathsOf(SMALL));
    const [first, second] = pathsOf(SMALL);
    await setLights(page, lightsOf(laid, [{ path: first!, uncommitted: [["fix-first-use-walk", 90]] }, { path: second!, uncommitted: [["fix-first-use-walk", 100]] }], Date.now(), 2));
    await readAgain(page);
    await expect(page.getByTestId("field-lights")).toHaveAttribute("data-lit", "2");
    await expect(page.getByTestId("field-legend"), "one session has nothing to share a file with").not.toContainText("Changed in two worktrees");
    await rowOf(page, "First use, step by step").getByRole("button").first().click();
    await expect(page.getByTestId("field-lights")).toHaveAttribute("data-lit", "2");
  });

  test("twelve sessions: Work folds them to a count, lists each in a list that scrolls, and opens one with every subagent", async ({ page }) => {
    await openSamples(page, TWELVE, { load: TWELVE_LOADED });
    const fold = page.getByTestId("work-elsewhere");
    await expect(fold).toHaveText(/12$/);
    await fold.click();
    const listed = page.getByTestId("work-elsewhere-list");
    await expect(listed.getByRole("button")).toHaveCount(12);
    // From session 6 on a tile keeps its number and gives its colour up.
    expect(await listed.locator("[data-session-number]").evaluateAll((tiles) => new Set(tiles.map((tile) => getComputedStyle(tile).backgroundColor)).size)).toBeLessThanOrEqual(6);
    expect(await scrolls(page, "work-elsewhere-list")).toBe(true);
    await openElsewhere(page, "Move the layout to Rust");
    await expect(opened(page).getByTestId("monitor-subagent")).toHaveCount(8);
  });

  test("twelve sessions: Timeline lists each beside this computer, and scrolls", async ({ page }) => {
    await openSamples(page, TWELVE, { view: "timeline", load: TWELVE_LOADED });
    await page.setViewportSize({ width: 1440, height: 420 });
    await expect(page.getByTestId("timeline-watch")).toHaveCount(13);
    expect(await scrolls(page, "timeline-watch-list")).toBe(true);
  });

  test("waiting: each with its command on Work, the longest first, and the pill beside the tabs alone", async ({ page }) => {
    await openSamples(page, waitingSample(waitingSample(FIVE, 503, ["git", "push"], 300), 504, ["pnpm", "build"], 60));
    await expect(workRows(page)).toHaveCount(2);
    for (const [at, name, command] of [[0, "Rebuilt review screen", "git push"], [1, "Panel redesign", "pnpm build"]] as const) {
      await expect(workRows(page).nth(at)).toContainText(name);
      await expect(workRows(page).nth(at).getByTestId("work-asked-command")).toHaveText(command);
    }
    await expect(page.getByTestId("work-elsewhere")).toHaveText(/3$/);
    await expect(pill(page)).toHaveCount(0);
    for (const key of ["timeline", "resources", "worktrees"] as const) {
      await openView(page, key);
      await expect(pill(page)).toContainText("Rebuilt review screen");
      await expect(pill(page)).toContainText("+1");
    }
  });

  test("failed, quiet and finished: each row says which, and for how long", async ({ page }) => {
    const failed = withSample(FIVE, 502, { state: "failed", subagents: [], steps: [{ words: ["pnpm", "test"], kind: "test", startedAgoS: 400, endedAgoS: 240, failed: true }] });
    const quiet = withSample(failed, 503, { subagents: [], steps: [{ words: ["sleep", "3600"], startedAgoS: 1_200, endedAgoS: null }] });
    await openSamples(page, withSample(quiet, 505, { state: "replied" }));
    await page.getByTestId("work-elsewhere").click();
    await expect(elsewhereRowOf(page, "A long session name")).toContainText("failed · 4 min ago");
    await expect(elsewhereRowOf(page, "Rebuilt review screen")).toContainText("quiet");
    await expect(elsewhereRowOf(page, "Read the session list")).toContainText("finished 4 min ago");
    await openElsewhere(page, "Read the session list");
    await expect(opened(page)).toContainText("3 files not committed");
  });

  test("loaded, then overloaded: Resources names the cause, and red comes only with the second", async ({ page }) => {
    // A change of verdict waits for six samples in a row, five seconds apart.
    test.slow();
    await openResources(page, { ...LOADED, mac: { ...LOADED.mac!, cpuCores: 16.6 } });
    const cpu = vitals(page).locator('[data-vital="cpu"]');
    await expect(cpu).toContainText(/16\.6\s*\/\s*18/);
    await expect(cpu).not.toContainText("Overloaded");
    await expect(page.getByTestId("monitor-cause")).toHaveText("16.6 of 18 cores in use");
    const ink = () => page.getByTestId("monitor-cause").evaluate((words) => getComputedStyle(words).color);
    const calm = await ink();
    await setLoad(page, { ...LOADED, mac: { ...LOADED.mac!, cpuCores: 17.8, loadAverage1: 58} });
    await expect(cpu).toContainText("Overloaded", { timeout: 40_000 });
    await expect(page.getByTestId("monitor-cause")).toHaveText("3.2 times more work than cores over the last minute");
    expect(await ink()).not.toBe(calm);
  });

  test("load off, then failed: the tool uses stay, nothing reads as zero, and the return is spoken", async ({ page }) => {
    await openTimeline(page, { recordedS: 60 });
    const spoken = page.getByRole("status").filter({ hasText: "Atlas reads this computer's load again." });
    await passTime(page, 5, 0, () => failedLoad);
    await expect(vitals(page)).toContainText("CPU not read");
    await expect(spoken).toHaveCount(0);
    await passTime(page, 5, 0, () => loadAt(0));
    await expect(spoken).toHaveCount(1);

    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-load").getByRole("radio", { name: "Off" }).click();
    await page.keyboard.press("Escape");
    await expect(vitals(page)).toHaveText("CPU offMemory offPorts off");
    await expect(page.getByTestId("timeline-chart")).toContainText("Tool uses");
    await expect(page.getByTestId("timeline-off")).toContainText("Atlas does not read memory, CPU, GPU or ports.");
    await tab(page, "resources").click();
    await expect(page.getByTestId("monitor-resources")).toContainText("Atlas does not read memory, CPU, GPU or ports.");
    await expect(page.getByTestId("monitor-load-turn-on")).toBeVisible();
  });

  test("steps off: Timeline keeps its chart and says nothing of steps", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.stepsRead", "off"));
    await openSamples(page, FIVE, { view: "timeline" });
    await expect(page.getByTestId("timeline-chart")).toBeVisible();
    await expect(page.getByTestId("timeline-band")).toHaveCount(0);
    await expect(page.getByTestId("timeline-failure")).toHaveCount(0);
    await expect(page.getByTestId("timeline-chart")).toContainText("Tool uses");
  });

  test("session status off: the agents stay by their worktree, with no wait, and its switch brings the wait back", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.sessionListRead", "off"));
    await openSamples(page, waitingSample(FIVE, 503, ["git", "push"], 300));
    const fold = page.getByTestId("work-elsewhere");
    await expect(fold).toHaveText(/5$/);
    await fold.click();
    await expect(elsewhereRowOf(page, "feat/rebuilt-review")).toBeVisible();
    await expect(elsewhereRowOf(page, "Rebuilt review screen")).toHaveCount(0);
    await expect(workRows(page)).toHaveCount(0);

    await openView(page, "worktrees");
    await expect(page.getByTestId("work-status-session-list")).toHaveText("Session status off");
    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-session-list").getByRole("radio", { name: "On" }).click();
    await page.keyboard.press("Escape");
    await page.getByTestId("monitor-to-work").click();
    await expect(workRows(page).first()).toContainText("Rebuilt review screen", { timeout: 15_000 });
    await expect(workRows(page).first().getByTestId("work-asked-command")).toHaveText("git push");
  });

  test("a worktree left out: the field says so", async ({ page }) => {
    await openSamples(page, FIVE);
    const laid = await drawField(page, pathsOf(SMALL), 71, ["fix-first-use-walk"]);
    await setLights(page, lightsOf(laid, [], Date.now(), 2));
    await readAgain(page);
    await expect(page.getByTestId("field-left-out")).toHaveText("1 worktree drawn in part");
    await expect(page.getByTestId("field-left-out")).toHaveAttribute("title", "1 worktree is not drawn in full: too many file names or uncommitted files.");
    for (const width of [1280, 1440, 1728]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.getByTestId("field-left-out").evaluate((words) => words.scrollWidth - words.clientWidth), `cut at ${width}`).toBe(0);
    }
    await setField(page, { ...laid.read, status: "failed", generation: 0, files: 0, folders: [], leaves: [], positions: "" });
    await readAgain(page);
    await expect(page.getByTestId("field-line")).toContainText("Git could not list the file names.");
    await expect(rows(page)).toHaveCount(5);
  });

  test("a repository past one dot a file: the legend says how many files a dot is", async ({ page }) => {
    await openSamples(page, FIVE);
    await page.setViewportSize({ width: 1040, height: 640 });
    const laid = await drawField(page, pathsOf(HUGE));
    expect(laid.read.filesPerDot).toBeGreaterThan(1);
    await expect(page.getByTestId("field-legend")).toContainText(`One dot is ${laid.read.filesPerDot} files`);
  });

  test("Linux: the agents stand on Work by their branch, and none is said to wait", async ({ page }) => {
    // Claude Code's own list is never read there, so what an agent does or asks is not known.
    await openFour(page, { system: "linux", load: NO_SOURCE, pulse: null, sessions: [], sessionsRead: "unsupported" });
    const fold = page.getByTestId("work-elsewhere");
    await expect(fold).toHaveText(/4$/);
    await fold.click();
    for (const branch of ["feat/export-csv", "fix/date-format", "feat/chart-colors", "chore/lint-rules"]) await expect(elsewhereRowOf(page, branch)).toBeVisible();
    await expect(page.getByTestId("work-elsewhere-list")).not.toContainText("Needs you");
    await expect(workRows(page)).toHaveCount(0);
  });

  test("another session list answer: a session that stops waiting leaves its card", async ({ page }) => {
    const waiting = waitingSample(FIVE, 503, ["git", "push"], 300);
    await openSamples(page, waiting, { view: "worktrees" });
    await expect(pill(page)).toBeVisible();
    await setSessions(page, FIVE.map((sample) => sessionOf(Date.now(), sample)));
    await expect(pill(page)).toHaveCount(0, { timeout: 15_000 });
  });
});
