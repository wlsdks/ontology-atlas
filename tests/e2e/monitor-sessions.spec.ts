import { expect, test, type Locator, type Page } from "@playwright/test";

import type { LoadAnswer } from "../../src/shared/contract/work-status";
import { agentsOf } from "./agent-talks";
import { askWrite, rail, startWritingTurn, VAULT_ROOT } from "./library/library-turn-run-fixture";
import { FIVE, monitorWorld, sessionOf, waitingSample, withSample, type SampleSession } from "./monitor-sessions-fixture";
import { elsewhereRowOf, elsewhereRows, inAtlas, openElsewhere, taskOf, workRowOf, workRows } from "./work-screen-fixture";
import {
  PUSH_COMMAND,
  askCommand,
  bridgeCalls,
  failOnConsoleNoise,
  installWorkStatusBridge,
  loadGroup,
  openWorkStatus,
  pictureD,
  setHidden,
  setLoad,
  setRows,
  setSessions,
  setTrail,
  setWords,
  REPO_ROOT,
} from "./work-status-bridge";

/**
 * Who needs the person and what each agent does, with the bridge stubbed, as Work shows it on macOS and
 * Linux (criterion 1 of `docs/specs/2026-12-22-work-monitor.md`).
 * The states' rules are proven in `running-board.test.ts`, the order and what an opened session
 * shows in `src/views/work-status/ui/sessions` and `ui/work`, the answer guard's cases in
 * `src/views/work-status/ui/ask/WaitCard.test.tsx`.
 *
 * An outside agent is a Claude Code session the session list reports; an Atlas conversation is the
 * Library harness's agent, in which the bridge raises a command request (`askCommand`).
 */

const MB = 1024 ** 2;
const GB = 1024 ** 3;

/** The one agent opened beside Work's list. */
const stage = (page: Page) => page.getByTestId("work-elsewhere-stage");
const allow = (page: Page) => page.getByTestId("running-ask-allow");
const deny = (page: Page) => page.getByTestId("running-ask-deny");

/** Every row's key and place in the pane, in drawn order. */
const places = (each: Locator) => each.evaluateAll((all) => all.map((row) => `${(row as HTMLElement).dataset.glide} ${Math.round(row.getBoundingClientRect().top)} ${Math.round(row.getBoundingClientRect().height)}`));
const middleOf = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** Parks the pointer away from the list, where its rows may move. */
const pointerAway = (page: Page) => page.mouse.move(2, (page.viewportSize()?.height ?? 900) - 2);

/** Runs the page's paused clock on, a quarter second at a time, so each read's answer lands between. */
async function runFor(page: Page, ms: number) {
  for (let left = ms; left > 0; left -= 250) await page.clock.runFor(Math.min(250, left));
}

async function openSessions(page: Page, samples: readonly SampleSession[], options: { nowMs?: number; load?: LoadAnswer; height?: number } = {}) {
  const world = monitorWorld(options.nowMs ?? Date.now(), samples);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", sessions: world.sessions, ...(options.load === undefined ? {} : { load: options.load }), width: 1440, height: options.height ?? 900 });
  await expect(page.getByTestId("work-elsewhere").or(workRows(page)).first()).toBeVisible();
  await pointerAway(page);
}

const setSamples = (page: Page, nowMs: number, samples: readonly SampleSession[]) => setSessions(page, samples.map((sample) => sessionOf(nowMs, sample)));

test.describe("Work's agents", () => {
  failOnConsoleNoise();

  test("says a wait at once under the pointer while no row moves, and puts it first once the pointer leaves", async ({ page }) => {
    const nowMs = Date.now();
    const samples = FIVE.map(inAtlas);
    const world = monitorWorld(nowMs, samples);
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", sessions: world.sessions, tasks: samples.map((sample) => taskOf(nowMs, sample)), width: 1440, height: 900 });
    await expect(workRows(page)).toHaveCount(5);
    // Until a task stands open, the first wait to be read opens its own.
    await expect(page.getByTestId("work-task")).toBeVisible();
    const row = workRowOf(page, "Panel redesign");
    await expect(row).toHaveAttribute("data-state", "working");
    const at = await middleOf(row);
    await page.mouse.move(at.x, at.y);
    const before = await places(workRows(page));

    await setSamples(page, Date.now(), waitingSample(samples, 504, ["git", "push", "-u", "origin", "feat/panel-redesign"], 4));
    // A pointer that lies still holds nothing, so it keeps moving until the page has read the wait and says it aloud.
    const spoken = page.getByRole("status").filter({ hasText: "Panel redesign needs you" });
    let step = 0;
    await expect(async () => {
      step += 1;
      await page.mouse.move(at.x + (step % 2) * 3, at.y);
      expect(await spoken.count()).toBe(1);
    }).toPass({ intervals: [200], timeout: 15_000 });
    await expect(row).toHaveAttribute("data-waits", "true");
    await expect(row).toContainText("It wants to run a command");
    expect(await places(workRows(page))).toEqual(before);

    await pointerAway(page);
    await expect(workRows(page).first()).toContainText("Panel redesign");
    await expect(workRows(page).first().getByTestId("work-asked-command")).toHaveText("git push -u origin feat/panel-redesign");
  });

  test("tells where to answer an agent started outside Atlas, and sends its program nothing", async ({ page }) => {
    await openSessions(page, waitingSample(FIVE, 505, ["git", "push", "-u", "origin", "fix/session-list-homes"], 240));
    const row = workRows(page).first();
    await expect(row.getByTestId("work-asked-command")).toHaveText("git push -u origin fix/session-list-homes");
    const invoked = async () => (await bridgeCalls(page)).invoked.map(({ command }) => command);
    // The project's own terminal opens by itself as Work does.
    await expect.poll(async () => (await invoked()).slice((await invoked()).indexOf("terminal_attach"))).toContain("quit_words_held");
    const before = (await invoked()).length;
    await row.getByRole("button").first().click();
    const card = stage(page);
    await expect(card.getByTestId("running-ask-question")).toHaveText("Push 2 commits to origin?");
    await expect(card.getByTestId("running-ask-command")).toHaveText("git push -u origin fix/session-list-homes");
    await expect(card.getByTestId("running-ask-where")).toContainText("Answer in Claude Code in Ghostty");
    await expect(card.getByTestId("work-elsewhere-says")).toHaveText("Waiting for your answer.");
    for (const button of ["allow", "deny", "open-there"]) await expect(page.getByTestId(`running-ask-${button}`)).toHaveCount(0);
    await expect(stage(page).getByTestId("monitor-opened")).toBeVisible();
    await page.keyboard.press("Enter");
    const since = (await invoked()).slice(before);
    expect(since.filter((command) => !/^work_status_|^plugin:|^task_asks$|^started_work_(list|preview)$|^project_(start|terminals)$|^terminal_(resize|runs_program)$/.test(command)), "commands besides the screen's own reads").toEqual([]);
    expect((await bridgeCalls(page)).stopsAsked).toEqual([]);
  });

  test("shows what was asked and answered of the opened session alone, and nothing once it is switched off", async ({ page }) => {
    await openSessions(page, withSample(FIVE, 501, { state: "replied", subagents: [] }));
    const said = (request: string, answer: string) => ({ kind: "read" as const, request: { text: request, isCut: false }, answer: { text: answer, isCut: false } });
    await setWords(page, { 501: said("make it faster", `${"A long line. ".repeat(130)}\n\nShall I commit?`), 503: said("not opened", "not opened") });
    const asked = async () => (await bridgeCalls(page)).sent.filter((sent) => sent.includes("openedPid")).map((sent) => (JSON.parse(sent) as { openedPid: number | null }).openedPid);
    expect(await asked(), "asks while no session is open").toEqual([]);

    await openElsewhere(page, "First use, step by step");
    await expect(stage(page).getByTestId("work-last-request")).toContainText("make it faster");
    const answer = stage(page).getByTestId("work-last-answer");
    // What it asks at the end stands under the fold.
    await expect(answer.getByText("Shall I commit?").last()).toBeInViewport();
    await answer.getByRole("button", { name: "Show all" }).click();
    await expect(answer.getByText("Shall I commit?")).toHaveCount(1);
    await expect(page.getByText("not opened")).toHaveCount(0);
    expect(new Set((await asked()).filter((pid) => pid !== null)), "sessions asked about").toEqual(new Set([501]));

    await page.evaluate(() => {
      localStorage.setItem("atlas.workStatus.wordsRead", "off");
      window.dispatchEvent(new StorageEvent("storage", { key: "atlas.workStatus.wordsRead", newValue: "off" }));
    });
    await expect(stage(page).getByTestId("work-last-request")).toHaveCount(0);
    await expect(answer).toHaveCount(0);
    expect((await asked()).at(-1), "Rust is told to let go").toBeNull();
  });

  test("calls a session failed only after a failed step stood last for 60 s", async ({ page }) => {
    const startMs = Date.UTC(2026, 11, 22, 9, 0, 0);
    await page.clock.install({ time: startMs });
    const samples = withSample(FIVE, 502, { subagents: [], steps: [{ words: ["pnpm", "checks:changed"], startedAgoS: 90, endedAgoS: 20, failed: true }] });
    await openSessions(page, samples, { nowMs: startMs });
    await page.clock.pauseAt(startMs + 30_000);
    await runFor(page, 5_000);
    await openElsewhere(page, "A long session name");
    const failing = stage(page);
    await expect(failing).toHaveAttribute("data-state", "working");
    await expect(failing).toContainText("failed · 55 s ago");
    await runFor(page, 10_000);
    await expect(failing).toHaveAttribute("data-state", "failed");
    await expect(failing).toContainText("Failed 1 min ago.");
    await expect(elsewhereRowOf(page, "A long session name")).toContainText("failed · 1 min ago");
  });

  test("holds new steps back while the opened agent is scrolled, and shows them on a press", async ({ page }) => {
    const nowMs = Date.now();
    const steps = Array.from({ length: 10 }, (_, index) => ({ words: ["cat", `notes-${index + 1}.md`], startedAgoS: 60 - index * 5, endedAgoS: 58 - index * 5 }));
    const samples = withSample(FIVE, 501, { steps });
    await openSessions(page, samples, { height: 420 });
    await openElsewhere(page, "First use");
    const opened = page.getByTestId("monitor-opened");
    const shown = opened.getByTestId("monitor-opened-step");
    // The newest stands over them.
    await expect(page.getByTestId("work-doing-now")).toContainText("notes-10.md");
    await expect(shown).toHaveCount(5);
    await expect(shown.first()).toContainText("notes-9.md");
    await page.getByTestId("monitor-more-steps").click();
    await expect(shown).toHaveCount(9);
    await shown.first().hover();
    await page.mouse.wheel(0, 80);
    await expect.poll(() => stage(page).evaluate((pane) => pane.scrollTop)).toBeGreaterThan(0);

    await setSamples(page, nowMs, withSample(samples, 501, { steps: [...steps, { words: ["cat", "notes-11.md"], startedAgoS: 3, endedAgoS: 2 }, { words: ["cat", "notes-12.md"], startedAgoS: 1, endedAgoS: null }] }));
    const waiting = page.getByTestId("monitor-new-steps");
    await expect(waiting).toHaveText("2 new steps");
    await expect(shown.first()).toContainText("notes-9.md");
    await waiting.click();
    await expect(shown.first()).toContainText("notes-11.md");
    await expect(waiting).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);
  });

  test("calls a hung agent quiet at ten minutes, and keeps a long build at work by its CPU", async ({ page }) => {
    const startMs = Date.UTC(2026, 11, 22, 9, 0, 0);
    await page.clock.install({ time: startMs });
    const samples: SampleSession[] = [
      // It spins at full CPU in its own program and writes no record; its dev server was there before its step.
      { branch: "feat/spinner", pid: 311, name: "Hung agent", steps: [{ words: ["pnpm", "exec", "vitest", "run"], kind: "test", startedAgoS: 5, endedAgoS: null }] },
      // A 25-minute step with no record since; its child uses 0.2 core.
      { branch: "feat/long-build", pid: 312, name: "Long build", steps: [{ words: ["cargo", "build", "--release"], kind: "build", startedAgoS: 1_500, endedAgoS: null }] },
    ];
    const session = (stepCpuCores: number, groups: ReturnType<typeof loadGroup>[]) => ({ memoryBytes: GB, cpuCores: 1, groups, stepCpuCores });
    const agentProgram = loadGroup("agent", 1, 300 * MB, 0.05);
    const loadWith = (building: ReturnType<typeof session>): LoadAnswer => ({ status: "read", mac: null, ports: null, outsidePrograms: null, weights: [], sessions: { 311: session(0, [loadGroup("agent", 1, 600 * MB, 1), loadGroup("node", 2, 400 * MB, 0.9)]), 312: building } });
    const building = (cores: number) => session(cores, [agentProgram, loadGroup("rust", 1, 2 * GB, cores)]);
    await openSessions(page, samples, { nowMs: startMs, load: loadWith(building(0.2)) });
    let atMs = startMs + 30_000;
    await page.clock.pauseAt(atMs);
    const runTo = async (untilMs: number) => {
      for (; atMs < untilMs; atMs += 1_000) await page.clock.runFor(1_000);
    };
    const row = stage(page);
    const hung = () => openElsewhere(page, "Hung agent");
    const build = () => openElsewhere(page, "Long build");

    await runTo(startMs + 180_000);
    await hung();
    await expect(row).toHaveAttribute("data-state", "working");
    await expect(row).toContainText("no CPU for 3 min");
    await build();
    await expect(row).toHaveAttribute("data-state", "working");
    await expect(row).toContainText("running 28 min");
    await expect(row).not.toContainText("no CPU");

    // Its child asleep reads "no CPU", still at work.
    await setLoad(page, loadWith(building(0)));
    await runTo(startMs + 260_000);
    await expect(row).toHaveAttribute("data-state", "working");
    await expect(row).toContainText("no CPU for 1 min");

    // Killed, it is quiet within 2 min 6 s.
    await setLoad(page, loadWith(session(0, [agentProgram])));
    await runTo(startMs + 260_000 + 136_000);
    await expect(row).toHaveAttribute("data-state", "quiet");

    await runTo(startMs + 590_000);
    await hung();
    await expect(row).toHaveAttribute("data-state", "working");
    await runTo(startMs + 602_000);
    await expect(row).toHaveAttribute("data-state", "quiet");
    await expect(row).toContainText("No activity for 10 min.");
  });

  test("keeps an ended session's steps where it is open", async ({ page }) => {
    const nowMs = Date.now();
    const [gone, stays] = [FIVE[0]!, FIVE[4]!];
    const worktreeId = gone.branch.replaceAll("/", "-");
    const world = monitorWorld(nowMs, [gone, stays]);
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", sessions: world.sessions, width: 1440, height: 900 });
    const line = { words: ["cat", "src/kept.ts"], description: null, scriptLines: null, kind: null };
    await setTrail(page, { serial: 9, whole: true, gone: [], hands: [{ pid: gone.pid, subagent: null, knownSinceMs: 0, firstSeq: 0, steps: [{ seq: 0, tool: "Bash", line, startedAtMs: nowMs - 60_000, endedAtMs: nowMs - 59_000, failed: false }] }] });
    const opened = page.getByTestId("monitor-opened");
    await openElsewhere(page, gone.name);
    await expect(opened.getByTestId("monitor-opened-step"), "the steps set here are read").toHaveCount(1, { timeout: 20_000 });
    await expect(opened.getByTestId("monitor-opened-step")).toContainText("cat src/kept.ts");

    await setSamples(page, nowMs, [stays]);
    const leaves = (program: "running" | "ended") => world.rows.map((row) => (row.id === worktreeId
      ? { ...row, agentProcesses: [], leftAgents: row.agentProcesses.map(({ pid, tool, startedAt }) => ({ pid, tool, startedAt, lastHereMs: nowMs - 120_000, program, terminal: null })) }
      : row));
    await setRows(page, leaves("running"));
    await expect(stage(page)).toHaveAttribute("data-state", "quiet", { timeout: 20_000 });
    await expect(stage(page)).toContainText("No activity for 2 min.");
    await setRows(page, leaves("ended"));
    await expect(stage(page)).toContainText("Its program ended 2 min ago.", { timeout: 20_000 });
    await expect(opened.getByTestId("monitor-opened-step")).toContainText("cat src/kept.ts");
  });

  test("goes on in Atlas with a session that ended elsewhere, and says why while it still runs there", async ({ page }) => {
    const nowMs = Date.now();
    const [gone, stays] = [{ ...FIVE[0]!, state: "replied" as const, subagents: [] }, FIVE[4]!];
    const world = monitorWorld(nowMs, [gone, stays]);
    const goesOnAs = { task: taskOf(nowMs, gone, { title: gone.branch }), refused: ["ended-session-runs" as const] };
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", sessions: world.sessions, goesOnAs, width: 1440, height: 900 });
    await setWords(page, { [gone.pid]: { kind: "read", request: { text: "make it faster", isCut: false }, answer: null } });
    await openElsewhere(page, gone.name);
    const guide = stage(page).getByTestId("work-elsewhere-guide");
    await expect(guide).toContainText("End this session in Ghostty to go on with it here.");
    const goOn = guide.getByRole("button", { name: "Continue here" });
    await expect(goOn, "while its program runs").toHaveCount(0);

    await setSamples(page, nowMs, [stays]);
    await setRows(page, world.rows.map((row) => (row.id === gone.branch.replaceAll("/", "-") ? { ...row, agentProcesses: [] } : row)));
    await expect(guide).toContainText("This session ended in Ghostty.", { timeout: 20_000 });
    await expect(stage(page).getByTestId("work-last-request"), "what one decides by whether to go on").toContainText("make it faster");
    await goOn.click();
    await expect(guide.getByRole("alert")).toContainText("This session still runs in another app.");
    await goOn.click();
    await expect(stage(page)).toHaveCount(0);
    await expect(workRowOf(page, gone.branch)).toHaveCount(1);
    await expect(page.getByTestId("work-task")).toBeVisible();
    const sent = (await bridgeCalls(page)).sent.filter((each) => each.includes('"pid"') && each.includes('"cols"'));
    expect(sent.map((each) => (JSON.parse(each) as { input: { pid: number } }).input.pid)).toEqual([gone.pid, gone.pid]);
  });

  test("goes on in a terminal of the project's own folder with a session that ended there, and says before that a worktree gets a branch", async ({ page }, testInfo) => {
    const nowMs = Date.now();
    const [inMain, detached, stays] = [{ ...FIVE[0]!, state: "replied" as const, subagents: [] }, { ...FIVE[3]!, state: "replied" as const, subagents: [] }, FIVE[4]!];
    const world = monitorWorld(nowMs, [inMain, detached, stays]);
    const idOf = ({ branch }: { branch: string }) => branch.replaceAll("/", "-");
    const ended = world.rows.filter(({ mainCheckout }) => !mainCheckout).map((row) => {
      if (row.id === idOf(inMain)) return { ...row, agentProcesses: [], path: REPO_ROOT, mainCheckout: true, branch: "main" };
      return row.id === idOf(detached) ? { ...row, agentProcesses: [], branch: null } : row;
    });
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", locale: "ko", sessions: world.sessions, goesOnInFolder: REPO_ROOT, width: 1440, height: 900 });
    await openElsewhere(page, detached.name);
    await setSamples(page, nowMs, [stays]);
    await setRows(page, ended);
    const guide = stage(page).getByTestId("work-elsewhere-guide");
    await expect(guide).toContainText("지금 커밋에 새 브랜치를 만들고", { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath("no-branch-ko.png") });
    await openElsewhere(page, inMain.name);
    await expect(guide).toContainText("그 폴더의 터미널 탭에서 같은 대화를 이어 해요");
    await page.screenshot({ path: testInfo.outputPath("own-folder-ko.png") });
    await guide.getByRole("button", { name: "여기서 이어 하기" }).click();
    await expect(stage(page)).toHaveCount(0);
    await expect(page.getByTestId("work-project")).toBeVisible();
    await expect(page.getByTestId("work-task"), "no task is made").toHaveCount(0);
    await expect(page.getByRole("tab", { name: inMain.name }), "its tab has its name").toBeVisible();
    await expect(elsewhereRowOf(page, inMain.name), "it is not offered a second time").toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("opened-in-own-folder-ko.png") });
  });

  test("draws a long command on one line, and no step or path wider than its place", async ({ page }) => {
    const words = ["pnpm", "vitest", "--run", ...Array.from({ length: 30 }, (_, index) => `src/part/number-${index}.test.ts`)];
    const deep = `src/${"folder/".repeat(20)}rows.ts`;
    const world = monitorWorld(Date.now(), withSample(FIVE, 501, { steps: [{ words, startedAgoS: 50, endedAgoS: 40 }, { words, startedAgoS: 5, endedAgoS: null }], files: [[deep, 10]] }));
    await openWorkStatus(page, world.rows, world.activity, { sessions: world.sessions, width: 2400, height: 1500 });
    await openElsewhere(page, "First use, step by step");
    for (const [width, height] of [[2400, 1500], [1512, 900], [1040, 720]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId("work-doing-now")).toBeVisible();
      const lines = await page.getByTestId("work-doing-now").getByTestId("monitor-step").evaluate((element) => Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)));
      expect(lines, `at ${width}`).toBe(1);
      // Read before the next frame, the columns of the wider window still stand.
      await expect.poll(() => stage(page).evaluate((pane) => pane.scrollWidth - pane.clientWidth), `at ${width}`).toBe(0);
      const file = page.getByTestId("monitor-opened-file").first();
      await expect.poll(() => file.evaluate((row) => row.scrollWidth - row.clientWidth), `at ${width}`).toBe(0);
      await expect(file.getByText("rows.ts", { exact: true })).toBeVisible();
    }
  });

  test("reads nothing while hidden, drops every command after 10 s and then stands still, and carries on when shown", async ({ page }) => {
    await page.clock.install();
    await openSessions(page, FIVE);
    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(2);
    const command = "git push -u origin";
    await openElsewhere(page, "Read the session list");
    const screen = page.locator("main#main");
    await expect(screen).toContainText(command);
    await setHidden(page, true);
    // What the page sends on hiding, its switches, goes in the first second.
    await page.clock.runFor(1_000);
    const before = await bridgeCalls(page);
    for (let second = 1; second < 11; second += 1) await page.clock.runFor(1_000);
    await expect(screen).not.toContainText(command);
    await screen.evaluate((element) => {
      const target = window as unknown as { __screenChanges: number };
      target.__screenChanges = 0;
      new MutationObserver((records) => { target.__screenChanges += records.length; }).observe(element, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    for (let second = 11; second < 60; second += 1) await page.clock.runFor(1_000);
    const after = await bridgeCalls(page);
    // Whether the disk is full is asked on every screen and in a hidden window: it is told by a system notice.
    const reads = after.invoked.slice(before.invoked.length).map((each) => each.command).filter((command) => !/^(work_status_(set_|pause_)|build_output_rule_news$)/.test(command));
    expect(reads, "reads while hidden").toEqual([]);
    expect(after.hiddenFrames - before.hiddenFrames, "frames asked for while hidden").toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __screenChanges: number }).__screenChanges), "changes to the screen once the commands are gone").toBe(0);

    await setHidden(page, false);
    await page.clock.runFor(6_000);
    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThan(after.loadSamples);
    await expect(screen).toContainText(command);
  });
});

/**
 * The Library harness logs requests it has no stub for, so these tests leave the console alone:
 * what they prove is in the recorded invokes.
 */
test.describe("an Atlas conversation's command is answered on Work", () => {
  /**
   * Opens picture D in the Library harness's folder with its conversation started, then goes to Work, and stops the page's clock.
   * On Linux Claude Code's own list is not read.
   */
  async function openWithConversation(page: Page, system: "macos" | "linux") {
    await page.clock.install();
    const picture = pictureD(Date.now(), { asks: "atlas", root: VAULT_ROOT });
    const isLinux = system === "linux";
    const read = isLinux ? { sessions: [], sessionsRead: "unsupported" as const, load: { kind: "unknown", why: "no-source" } as const, pulse: null } : { sessions: picture.sessions, load: picture.load, pulse: picture.pulse };
    await installWorkStatusBridge(page, picture.rows, picture.activity, { over: true, system, root: VAULT_ROOT, ...read });
    await page.setViewportSize({ width: 1440, height: 900 });
    await startWritingTurn(page, isLinux ? { leftRunning: false } : {});
    await rail(page).getByTestId("app-nav-rail-item-workStatus").click();
    await expect(elsewhereRows(page)).toHaveCount(5);
    await expect(page.getByTestId("work-project").getByRole("textbox")).toBeAttached();
    await lookOver(page);
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 100);
    return picture;
  }

  /** Neither the pointer nor the focus rests on anything, as when the person has just looked over. */
  async function lookOver(page: Page) {
    await pointerAway(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }

  /** Opens the request that came last from its row in the list, at its first frames. */
  async function openAsked(page: Page) {
    const row = workRows(page).filter({ has: page.getByTestId("work-asked") });
    await runUntilDrawn(page, row);
    await row.getByRole("button").first().click();
    await runUntilDrawn(page, allow(page));
  }

  /** What the page answered request `id` with. */
  const answersTo = (page: Page, id: string) =>
    agentsOf(page).calls.flatMap((call) => (call.method === "answered" && call.params.ask === id ? [call.params.answer.kind] : []));

  /** Runs the stopped clock in small steps until `locator` is drawn, and returns at its first frames. */
  async function runUntilDrawn(page: Page, locator: Locator) {
    await expect(async () => {
      if (!(await locator.isVisible())) await page.clock.runFor(20);
      expect(await locator.isVisible()).toBe(true);
    }).toPass({ intervals: [10] });
  }

  test("Linux: answers nothing for a press where the request arrives, and once for a press 600 ms after it came", async ({ page }) => {
    const picture = await openWithConversation(page, "linux");
    const asked = askCommand(page, PUSH_COMMAND, picture.pushFolder);
    // A press on Allow at once, by hand or by key, answers nothing.
    await openAsked(page);
    const at = await middleOf(allow(page));
    await page.mouse.click(at.x, at.y);
    await runFor(page, 100);
    expect(answersTo(page, asked), "answers to a press as the request came").toEqual([]);
    await deny(page).focus();
    await page.keyboard.down("Enter");
    await page.clock.runFor(400);
    await page.keyboard.down("Enter");
    await page.clock.runFor(600);
    // Still held down from before: a repeat, never an answer.
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    expect(answersTo(page, asked)).toEqual([]);

    await allow(page).click();
    await expect.poll(() => answersTo(page, asked)).toEqual(["allow-once"]);
    await expect(allow(page)).toHaveCount(0);
  });

  test("Linux: asks the push with what a yes does, and answers that request alone, once", async ({ page }) => {
    const picture = await openWithConversation(page, "linux");
    const asked = askCommand(page, PUSH_COMMAND, picture.pushFolder);
    await openAsked(page);
    const card = stage(page);
    await expect(card).toHaveAttribute("data-group", "needsYou");
    await expect(card).toContainText("Push 2 commits to origin?");
    await expect(card.getByTestId("running-ask-command")).toHaveText(PUSH_COMMAND);
    await expect(card.getByTestId("running-ask-consequence")).toContainText("3 uncommitted files");
    await expect(allow(page)).toHaveText("Allow once");
    await expect(deny(page)).toHaveText("Deny");
    await expect(card.getByRole("button", { name: /^allow|always/i })).toHaveCount(1);
    expect((await bridgeCalls(page)).commandLines).toContain(PUSH_COMMAND);

    // Its commits open under it and answer nothing.
    await card.getByTestId("monitor-see-commits").click();
    await expect(page.getByTestId("monitor-commits")).toBeInViewport();
    await expect(page.getByTestId("monitor-commits")).toContainText("read config homes per session");
    await runFor(page, 1_000);

    // Two presses in one moment: only the first sends.
    await allow(page).evaluate((button) => {
      (button as HTMLElement).click();
      (button as HTMLElement).click();
    });
    await expect.poll(() => answersTo(page, asked)).toEqual(["allow-once"]);

    // The conversation's next request is denied, and the first keeps its own answer.
    await lookOver(page);
    await runFor(page, 1_500);
    const next = askCommand(page, "git push origin HEAD", picture.pushFolder);
    await openAsked(page);
    await expect(card.getByTestId("running-ask-command")).toHaveText("git push origin HEAD");
    // What Git says of the push comes after it, and starts the time without answers again.
    await runUntilDrawn(page, card.getByTestId("running-ask-consequence").filter({ hasText: "3 uncommitted files" }));
    await runFor(page, 600);
    await deny(page).click();
    await expect.poll(() => answersTo(page, next)).toEqual(["refuse"]);
    expect(answersTo(page, asked), "answers sent for the first request").toEqual(["allow-once"]);
  });

  test("macOS: asks in the list without taking the focus, and is answered beside it with its whole command, once", async ({ page }) => {
    const picture = await openWithConversation(page, "macos");
    const command = `git push origin ${"HEAD:refs/heads/a-branch-with-a-long-name-".repeat(6)}`;
    const box = page.getByTestId("work-project").getByRole("textbox");
    await box.focus();
    const asked = askCommand(page, command, picture.pushFolder);
    const row = workRows(page).filter({ has: page.getByTestId("work-asked") });
    await runUntilDrawn(page, row.getByText("read in its chat"));
    // The person types on as it comes, and the row shows no part of a command it has no room for.
    await expect(box).toBeFocused();
    await expect(row).toContainText(`${command.length} characters, read in its chat`);
    await expect(allow(page)).toHaveCount(0);

    await row.getByRole("button").first().click();
    await runUntilDrawn(page, allow(page));
    const at = await middleOf(allow(page));
    await page.mouse.click(at.x, at.y);
    await runFor(page, 100);
    expect(answersTo(page, asked), "answers to a press as the card came").toEqual([]);

    await expect(stage(page).getByTestId("running-ask-command")).toHaveText(command);
    expect(await stage(page).getByTestId("running-ask-command").evaluate((box) => [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight])).toEqual([0, 0]);
    await runFor(page, 1_000);
    await allow(page).click();
    await expect.poll(() => answersTo(page, asked)).toEqual(["allow-once"]);
    await expect(allow(page)).toHaveCount(0);
  });

  test("macOS: says what a yes does, drops a request its conversation answered, and opens a write there", async ({ page }) => {
    const picture = await openWithConversation(page, "macos");
    const asked = askCommand(page, "git push origin HEAD", picture.pushFolder);
    const row = workRows(page).filter({ has: page.getByTestId("work-asked-command") });
    await runUntilDrawn(page, row);
    await row.getByRole("button").first().click();
    await runUntilDrawn(page, deny(page));
    await expect(stage(page).getByTestId("running-ask-consequence")).toContainText("3 uncommitted files");
    await stage(page).getByTestId("monitor-see-commits").click();
    await expect(page.getByTestId("monitor-commits")).toContainText("read config homes per session");
    await runFor(page, 600);

    await page.evaluate(() => document.querySelector<HTMLElement>("[data-testid=talk-permission-allow]")!.click());
    await expect(deny(page)).toHaveCount(0);
    await expect.poll(() => answersTo(page, asked)).toEqual(["allow-once"]);

    // A write shows the question and Open there, and no Allow.
    await runFor(page, 1_500);
    await page.clock.resume();
    await askWrite(page, "wiki/architecture.md");
    await workRows(page).filter({ hasText: "It wants to change a file" }).getByRole("button").first().click();
    const openThere = page.getByTestId("running-ask-open-there");
    await expect(openThere).toBeVisible();
    await expect(allow(page)).toHaveCount(0);
    await openThere.click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.getByTestId("talk-permission-card")).toBeVisible();
  });
});
