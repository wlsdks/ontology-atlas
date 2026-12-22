import { expect, test, type Locator, type Page } from "@playwright/test";

import { askWrite, rail, startWritingTurn, VAULT_ROOT } from "./library/library-turn-run-fixture";
import {
  PICTURE_D_PIDS,
  PUSH_COMMAND,
  SYNC_AGO_S,
  askCommand,
  bridgeCalls,
  conversationSession,
  failOnConsoleNoise,
  installWorkStatusBridge,
  loadGroup,
  mainRow,
  openPictureD,
  openWorkStatus,
  pictureD,
  row,
  setHidden,
  setLoad,
  setRows,
  setSessions,
  stepsAt,
  subagentAt,
  type Row,
  type StepFixture,
} from "./work-status-bridge";

/**
 * The Running list, with the bridge stubbed: what slice 1's acceptance criteria 1 and 3-7 ask of
 * the screen (`docs/specs/2026-12-21-running-tab.md`). The board's rules are proven in
 * `src/shared/lib/work-status/signals/running-board.test.ts`, the clock's in `clock-lanes.test.ts`,
 * the answer's in `src/features/acp-session/model/permissions/running-answer.test.ts`.
 *
 * An outside agent is a Claude Code session the session list reports; an Atlas conversation is the
 * Library harness's agent, in which the bridge raises a command request (`askCommand`).
 */

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const GROUP_ORDER = ["needsYou", "trouble", "working", "finished", "idle"];
/** Row states that ask a question in place. */
const ASKING = new Set(["asks", "waitingApproval", "waitingAnswer"]);

const list = (page: Page) => page.getByTestId("agents-working");
const agentRow = (page: Page, name: string) => page.getByTestId("running-row").filter({ hasText: name });
const groupOf = (locator: Locator) => locator.evaluate((element) => element.closest("[data-testid=running-group]")?.getAttribute("data-group") ?? null);
const count = (page: Page, which: "agents" | "subagents" | "worktrees") => page.getByTestId(`running-count-${which}`);

/**
 * The text a person reads: a command's words and a line's parts are set apart by spacing, not by
 * spaces, so the children of a flex or grid box are joined here with one space each.
 */
const readable = (locator: Locator) =>
  locator.evaluate((element) => {
    const read = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
      if (!(node instanceof Element)) return "";
      const parts = [...node.childNodes].map(read);
      return /flex|grid/.test(getComputedStyle(node).display) ? parts.map((part) => part.trim()).filter(Boolean).join(" ") : parts.join("");
    };
    return read(element).replace(/\s+/g, " ").trim();
  });

/** Parks the pointer away from the list, where the list may move its rows. */
const pointerAway = (page: Page) => page.mouse.move(2, (page.viewportSize()?.height ?? 900) - 2);

/**
 * Leaves the list as a person does after an answer pressed in the page: focus goes and the pointer
 * passes through the list and out, so rows that arrived while it was held take their places.
 */
async function leaveList(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const box = await list(page).boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await pointerAway(page);
}

/** Waits until the page has read the session list `more` times beyond what it had when called. */
async function sessionReads(page: Page, more = 1) {
  const from = (await bridgeCalls(page)).asks;
  await expect.poll(async () => (await bridgeCalls(page)).asks).toBeGreaterThanOrEqual(from + more);
}

/** Waits until the page has taken `more` load samples beyond what it had when called. */
async function loadReads(page: Page, more = 1) {
  const from = (await bridgeCalls(page)).loadSamples;
  await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(from + more);
}

interface SessionFixture {
  worktreeId: string;
  pid: number;
  state: string;
  name: string;
  steps: StepFixture[];
  subagents?: ReturnType<typeof subagentAt>[];
}

const sessionAt = (nowMs: number, fixture: SessionFixture) => ({
  worktreeId: fixture.worktreeId,
  pid: fixture.pid,
  state: fixture.state,
  name: fixture.name,
  model: "claude-opus",
  subagents: { status: "read", running: fixture.subagents ?? [], unknown: 0 },
  steps: stepsAt(nowMs, fixture.steps),
});

/** A worktree whose one agent program is `pid`, started an hour before `nowMs`. */
const agentWorktree = (nowMs: number, branch: string, pid: number) =>
  row(branch, { agentProcesses: [{ pid, tool: "claudeCode", startedAt: Math.floor(nowMs / 1000) - 3600, terminal: "ghostty" }] });

const sessionLoad = (stepCpuCores: number | null, groups: ReturnType<typeof loadGroup>[]) => ({
  memoryBytes: groups.reduce((sum, group) => sum + group.memoryBytes, 0),
  cpuCores: groups.reduce((sum, group) => sum + (group.cpuCores ?? 0), 0),
  groups,
  stepCpuCores,
});
const CALM_MAC = { memoryUsedBytes: 30 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 3, coreCount: 12, gpuPercent: 5, loadAverage1: 3, loadAverage5: 3 };
const loadOf = (sessions: Record<number, ReturnType<typeof sessionLoad>>) => ({ status: "read", worktrees: {}, outside: [], sessions, mac: CALM_MAC });

/** `sessions` with the one of `pid` changed. */
const withSession = (sessions: unknown[], pid: number, change: (session: Row) => Row) =>
  sessions.map((session) => ((session as Row).pid === pid ? change(structuredClone(session as Row)) : session));

/** A step running now in the shape Rust answers. */
const runningStep = (words: string[], kind: string | null, startedAtMs: number) =>
  ({ tool: "Bash", line: { words, full: words.join(" "), description: null, scriptLines: null, kind }, startedAtMs, endedAtMs: null, failed: false });

/** Each row's box and lines, by its agent key. */
const rowBoxes = (page: Page) =>
  page.getByTestId("running-row").evaluateAll((rows) =>
    Object.fromEntries(rows.map((element) => {
      const box = element.getBoundingClientRect();
      return [element.getAttribute("data-agent-key") ?? "", { top: Math.round(box.top * 2) / 2, height: Math.round(box.height * 2) / 2, lines: element.getAttribute("data-lines"), state: element.getAttribute("data-state") }];
    })));

test.describe("Running list", () => {
  failOnConsoleNoise();

  test("puts each step on its row as the command's own words, without the folder or the heredoc", async ({ page }) => {
    const nowMs = Date.now();
    const rows = [mainRow(), agentWorktree(nowMs, "feat/cargo-tests", 301), agentWorktree(nowMs, "feat/pr-body", 302), agentWorktree(nowMs, "feat/session-lengths", 303)];
    const script = { words: ["python3"], full: "python3 - <<'EOF'", scriptLines: 42 };
    const sessions = [
      sessionAt(nowMs, { worktreeId: "feat-cargo-tests", pid: 301, state: "working", name: "Cargo tests", steps: [{ words: ["cargo", "test", "-p", "x"], full: "cd /long && cargo test -p x", kind: "test", startedAgoS: 12, endedAgoS: null }] }),
      sessionAt(nowMs, { worktreeId: "feat-pr-body", pid: 302, state: "working", name: "Pull request body", steps: [{ words: ["cat", ">", "pr.md"], full: "cat > $S/pr.md <<'E'", startedAgoS: 8, endedAgoS: null }] }),
      sessionAt(nowMs, {
        worktreeId: "feat-session-lengths", pid: 303, state: "working", name: "Session lengths",
        steps: [{ ...script, description: "Count session lengths", startedAgoS: 6, endedAgoS: null }],
        subagents: [subagentAt(nowMs, { number: 1, task: "Count turns", startedAgoS: 30, steps: [{ ...script, startedAgoS: 4, endedAgoS: null }] })],
      }),
    ];
    const load = loadOf({ 301: sessionLoad(0.8, [loadGroup("rust", 2, 900 * MB, 0.8)]), 302: sessionLoad(0.2, [loadGroup("other", 1, 10 * MB, 0.2)]), 303: sessionLoad(0.4, [loadGroup("python", 1, 80 * MB, 0.4)]) });
    await openWorkStatus(page, rows, {}, { sessions, load, width: 1440, height: 900 });
    await expect(count(page, "agents")).toHaveAttribute("data-count", "3");

    const cargo = agentRow(page, "Cargo tests").getByTestId("running-step").first();
    await expect.poll(() => readable(cargo)).toBe("cargo test -p x");

    const heredoc = agentRow(page, "Pull request body").getByTestId("running-step").first();
    await expect.poll(() => readable(heredoc)).toBe("cat > pr.md");

    const lengths = agentRow(page, "Session lengths");
    await expect.poll(() => readable(lengths.getByTestId("running-step").first())).toBe("python3 Count session lengths");
    // With no description, the program and the script's length.
    await expect.poll(() => readable(lengths.getByTestId("running-subagent").first().getByTestId("running-step"))).toBe("python3 script, 42 lines");
    // A session's step is Rust's reduction as read; the page reduces no command of its own.
    expect((await bridgeCalls(page)).commandLines).toEqual([]);
  });

  for (const width of [1040, 1440, 2400]) {
    test(`keeps one clock for every lane, rows at the height of their lines and groups apart at ${width} px`, async ({ page }) => {
      const nowMs = Date.now();
      const picture = await openPictureD(page, { width, height: 1000, nowMs });
      await expect(count(page, "agents")).toHaveAttribute("data-count", "5");
      await expect(count(page, "subagents")).toHaveAttribute("data-count", "14");
      await expect(count(page, "worktrees")).toHaveAttribute("data-count", "15");
      await pointerAway(page);

      // A fact at time t sits at the same x in every lane, and the clock's fifteen minutes are linear.
      const syncs = SYNC_AGO_S.map((ago) => nowMs - ago * 1000);
      const marks = await page.getByTestId("running-mark").evaluateAll((elements, times) =>
        elements
          .map((element) => {
            return { at: Number(element.getAttribute("data-at-ms")), left: element.getBoundingClientRect().left };
          })
          .filter((mark) => times.includes(mark.at)), syncs);
      for (const at of syncs) {
        const lefts = marks.filter((mark) => mark.at === at).map((mark) => mark.left);
        expect(lefts.length, `marks of the step that began ${(nowMs - at) / 1000} s ago`).toBeGreaterThanOrEqual(6);
        expect(Math.max(...lefts) - Math.min(...lefts), "the spread of one time's x across lanes").toBeLessThanOrEqual(1);
      }
      // The clock's labels stand over the same fifteen minutes the lanes draw.
      const clockWidth = await page.getByTestId("running-clock").locator(":scope > div").first().evaluate((axis) => axis.getBoundingClientRect().width);
      const [tenAgo, fiveAgo] = syncs.map((at) => marks.find((mark) => mark.at === at)!);
      expect(fiveAgo!.left - tenAgo!.left, "five minutes are a third of the clock").toBeCloseTo(clockWidth / 3, 0);

      // Rows of the same number of lines are the same height, and a row has the lines it names.
      const before = await rowBoxes(page);
      const heights = new Map<string, number[]>();
      // A waiting row asks its question in place, so it is measured apart from the rest.
      for (const box of Object.values(before).filter((each) => !ASKING.has(each.state ?? ""))) heights.set(box.lines ?? "", [...(heights.get(box.lines ?? "") ?? []), box.height]);
      for (const [lines, each] of heights) expect(Math.max(...each) - Math.min(...each), `rows of ${lines} lines`).toBeLessThanOrEqual(0.5);
      await expect(agentRow(page, "Move map layout to Rust")).toHaveAttribute("data-lines", "6");
      await expect(agentRow(page, "MCP tool cleanup")).toHaveAttribute("data-lines", "2");
      await expect(agentRow(page, "MCP tool cleanup").getByTestId("running-subagent")).toHaveCount(0);
      await expect(agentRow(page, "MCP tool cleanup").getByTestId("running-fold")).toHaveAttribute("aria-expanded", "false");

      // The gap between groups is larger than any gap inside one.
      const gaps = await page.getByTestId("running-group").evaluateAll((groups) => {
        const boxes = groups.map((group) => [...group.querySelectorAll("[data-testid=running-row]")].map((element) => element.getBoundingClientRect()));
        const inside = boxes.flatMap((rows) => rows.slice(1).map((box, index) => box.top - rows[index]!.bottom));
        const between = boxes.slice(1).map((rows, index) => rows[0]!.top - boxes[index]!.at(-1)!.bottom);
        return { inside, between };
      });
      expect(gaps.between.length, "gaps between groups").toBeGreaterThanOrEqual(3);
      expect(Math.min(...gaps.between), "the narrowest gap between groups").toBeGreaterThan(Math.max(0, ...gaps.inside));

      // Nothing in the list is set under 11.5 px.
      const small = await list(page).evaluate((root) => {
        const found: string[] = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent?.trim();
          if (text && node.parentElement && parseFloat(getComputedStyle(node.parentElement).fontSize) < 11.5) found.push(text);
        }
        return found;
      });
      expect(small, "text under 11.5 px").toEqual([]);

      // A new command replaces the words of its line: no row changes height.
      const command = ["cargo", "build", "--release", "-p", "map-layout-cli", "--features", "full"];
      const nextSessions = withSession(picture.sessions, PICTURE_D_PIDS.rustMove, (session) => {
        const steps = session.steps as { recent: Row[] };
        const open = steps.recent.at(-1)!;
        steps.recent = [...steps.recent.slice(0, -1), { ...open, endedAtMs: Date.now() - 2_000 }, runningStep(command, "build", Date.now() - 1_000)];
        return session;
      });
      await setSessions(page, nextSessions);
      await expect.poll(() => readable(agentRow(page, "Move map layout to Rust").getByTestId("running-step").first())).toContain("cargo build --release -p map-layout-cli");
      const afterCommand = await rowBoxes(page);
      for (const [key, box] of Object.entries(before)) {
        expect(afterCommand[key]?.height, `the height of ${key} after a new command`).toBe(box.height);
        expect(afterCommand[key]?.lines, `the lines of ${key} after a new command`).toBe(box.lines);
      }

      // A sixth subagent folds the five lines into one; a background job adds a line.
      const sixth = subagentAt(Date.now(), { number: 19, task: "Check the moved tests", startedAgoS: 5, steps: [{ words: ["cargo", "test", "-p", "map-layout"], kind: "test", startedAgoS: 4, endedAgoS: null }] });
      const withSixth = withSession(nextSessions, PICTURE_D_PIDS.rustMove, (session) => {
        (session.subagents as { running: unknown[] }).running.push(sixth);
        return session;
      });
      await setSessions(page, withSession(withSixth, PICTURE_D_PIDS.mcpCleanup, (session) => {
        (session.steps as { background: unknown[] }).background = [runningStep(["pnpm", "dev"], null, Date.now() - 3_000)];
        return session;
      }));
      const rustRow = agentRow(page, "Move map layout to Rust");
      await expect(rustRow).toHaveAttribute("data-lines", "2");
      await expect(rustRow.getByTestId("running-subagent")).toHaveCount(0);
      await expect(agentRow(page, "MCP tool cleanup")).toHaveAttribute("data-lines", "3");
      const afterStarts = await rowBoxes(page);
      const mcpKey = Object.keys(before).find((key) => key.endsWith(`:${PICTURE_D_PIDS.mcpCleanup}`))!;
      expect(afterStarts[mcpKey]!.height, "a background job adds a line").toBeGreaterThan(before[mcpKey]!.height);
      // Opened, the fold names all six, a line each.
      await rustRow.getByTestId("running-fold").click();
      await expect(rustRow.getByTestId("running-fold")).toHaveAttribute("aria-expanded", "true");
      await expect(rustRow.getByTestId("running-fold")).toContainText("6 subagents");
      await expect(rustRow.getByTestId("running-subagent")).toHaveCount(6);
    });
  }

  test("leaves a hung agent's lane empty after its last record and calls it quiet at ten minutes, and keeps a long build at work by its CPU", async ({ page }) => {
    const startMs = Date.UTC(2026, 11, 21, 9, 0, 0);
    await page.clock.install({ time: startMs });
    const hung = 311;
    const build = 312;
    const rows = [mainRow(), agentWorktree(startMs, "feat/spinner", hung), agentWorktree(startMs, "feat/long-build", build)];
    const sessions = [
      // It spins at full CPU in its own program and writes no record; its dev server was there before its step.
      sessionAt(startMs, { worktreeId: "feat-spinner", pid: hung, state: "working", name: "Hung agent", steps: [{ words: ["pnpm", "exec", "vitest", "run"], kind: "test", startedAgoS: 5, endedAgoS: null }] }),
      // A 25-minute step with no record since; its child uses 0.2 core.
      sessionAt(startMs, { worktreeId: "feat-long-build", pid: build, state: "working", name: "Long build", steps: [{ words: ["cargo", "build", "--release"], kind: "build", startedAgoS: 1_500, endedAgoS: null }] }),
    ];
    const spinning = sessionLoad(0, [loadGroup("agent", 1, 600 * MB, 1), loadGroup("node", 2, 400 * MB, 0.9)]);
    const building = (cores: number) => sessionLoad(cores, [loadGroup("agent", 1, 300 * MB, 0.05), loadGroup("rust", 1, 2 * GB, cores)]);
    await openWorkStatus(page, rows, {}, { sessions, load: loadOf({ [hung]: spinning, [build]: building(0.2) }), width: 1440, height: 900 });
    await expect(count(page, "agents")).toHaveAttribute("data-count", "2");
    await pointerAway(page);
    let atMs = startMs + 30_000;
    await page.clock.pauseAt(atMs);

    const hungRow = agentRow(page, "Hung agent");
    const buildRow = agentRow(page, "Long build");
    /** Runs the page's clock on to `untilMs`, a second at a time so every read's answer lands between. */
    const runTo = async (untilMs: number) => {
      while (atMs < untilMs) {
        const step = Math.min(1_000, untilMs - atMs);
        await page.clock.runFor(step);
        atMs += step;
      }
    };
    const leadMarks = (locator: Locator) =>
      locator.getByTestId("running-lane").first().getByTestId("running-mark").evaluateAll((marks) => marks.map((mark) => Number(mark.getAttribute("data-at-ms"))));

    // From 66 s its time changes at most once a minute; no mark falls after its last record.
    await runTo(startMs + 66_000);
    const ages: { atMs: number; text: string }[] = [];
    while (atMs < startMs + 246_000) {
      ages.push({ atMs, text: (await hungRow.getByTestId("running-age").first().innerText()).trim() });
      await runTo(atMs + 5_000);
    }
    const changes = ages.filter((age, index) => index > 0 && age.text !== ages[index - 1]!.text).map((age) => age.atMs);
    expect(changes.length, `the hung agent's times: ${ages.map((age) => age.text).join(", ")}`).toBeLessThanOrEqual(3);
    changes.slice(1).forEach((at, index) => expect(at - changes[index]!, "time between two changes").toBeGreaterThanOrEqual(55_000));
    expect(Math.max(...await leadMarks(hungRow)), "the hung agent's newest mark").toBeLessThanOrEqual(startMs - 5_000);
    expect(await groupOf(hungRow)).toBe("working");

    // The long build is seen by its CPU: marked up to now, and at work.
    expect(Math.max(...await leadMarks(buildRow)), "the long build's newest mark").toBeGreaterThan(atMs - 10_000);
    expect(await groupOf(buildRow)).toBe("working");

    // Its child asleep reads "no CPU", still at work.
    await setLoad(page, loadOf({ [hung]: spinning, [build]: building(0) }));
    await runTo(atMs + 70_000);
    await expect(buildRow).toContainText("no CPU");
    expect(await groupOf(buildRow)).toBe("working");

    // Killed, it is quiet within 2 min 6 s.
    await setLoad(page, loadOf({ [hung]: spinning, [build]: sessionLoad(0, [loadGroup("agent", 1, 300 * MB, 0.02)]) }));
    await runTo(atMs + 126_000);
    expect(await groupOf(buildRow)).toBe("trouble");

    // The hung agent is in Failed or quiet once ten minutes pass with no sign, plus one read.
    await runTo(Math.max(atMs, startMs - 5_000 + 600_000 + 6_000));
    expect(await groupOf(hungRow)).toBe("trouble");
  });

  test("tells where to answer an outside agent and sends nothing to its program", async ({ page }) => {
    await openPictureD(page);
    const waiting = agentRow(page, "Session list read");
    await expect(waiting).toBeVisible();
    expect(await groupOf(waiting)).toBe("needsYou");
    await expect.poll(() => readable(waiting)).toContain(PUSH_COMMAND);
    const where = waiting.getByTestId("running-ask-where");
    await expect(where).toContainText("iTerm");
    await expect(where).toContainText("session-list-config-homes");
    await expect(page.getByTestId("running-ask-allow")).toHaveCount(0);
    await expect(page.getByTestId("running-ask-deny")).toHaveCount(0);
    await expect(waiting.getByRole("button", { name: /allow|deny|always/i })).toHaveCount(0);

    // Opening it, and pressing what has focus there, sends no byte to the agent's program.
    await waiting.getByText("Session list read").first().click();
    await expect(page.getByTestId("running-agent-detail")).toBeVisible();
    await page.keyboard.press("Enter");
    await sessionReads(page);
    const sent = (await bridgeCalls(page)).invoked.map((each) => each.command);
    expect(sent.filter((command) => /^acp_(send|start)$|write|stdin|pty|terminal|kill|signal/i.test(command)), "commands that could reach a program").toEqual([]);
  });

  test("says once that Atlas does not read running programs where the system has no source", async ({ page }) => {
    await openWorkStatus(page, [mainRow()], {}, { agentProcessesRead: { kind: "unknown", why: "no-source" } });
    await expect(list(page).getByText("Atlas does not read running programs on Windows.")).toHaveCount(1);
    await expect(list(page).getByText("No agent is running")).toHaveCount(0);
  });

  test("says no agent is running where the system reads programs and none runs", async ({ page }) => {
    await openWorkStatus(page, [mainRow()]);
    await expect(list(page).getByText("No agent is running")).toHaveCount(1);
    await expect(list(page).getByText("Atlas does not read running programs on Windows.")).toHaveCount(0);
  });

  test("moves no row while the pointer is in the list, and shows a waiting and a quiet subagent among eighteen", async ({ page }) => {
    const nowMs = Date.now();
    const picture = await openPictureD(page, { nowMs, height: 1000 });
    await expect(count(page, "agents")).toHaveAttribute("data-count", "5");
    const lead = 331;
    const eighteen = Array.from({ length: 18 }, (_, index) => {
      const number = index + 1;
      if (number === 7) return subagentAt(nowMs, { number, task: "Review the docs", startedAgoS: 1_500, steps: [{ words: ["rg", "-n", "TODO", "docs"], startedAgoS: 700, endedAgoS: 660 }] });
      if (number === 12) return subagentAt(nowMs, { number, task: "Push the fix", startedAgoS: 300, steps: [{ words: ["git", "push", "origin", "HEAD"], startedAgoS: 3, endedAgoS: null }] });
      return subagentAt(nowMs, { number, task: `Part ${number}`, startedAgoS: 400, steps: [{ words: ["pnpm", "exec", "vitest", "run", `part-${number}`], kind: "test", startedAgoS: 60 + number, endedAgoS: null }] });
    });
    const crowd = sessionAt(nowMs, { worktreeId: "feat-crowd", pid: lead, state: "waitingApproval", name: "Eighteen hands", steps: [{ tool: "Agent", words: ["Part 18"], full: null, startedAgoS: 90, endedAgoS: null }], subagents: eighteen });

    // Hovered, the list holds still while the next reads bring a new agent and a session that waits.
    await agentRow(page, "Move map layout to Rust").hover();
    const held = await rowBoxes(page);
    await setRows(page, [...picture.rows, agentWorktree(nowMs, "feat/crowd", lead)]);
    await setSessions(page, [...withSession(picture.sessions, PICTURE_D_PIDS.mcpCleanup, (session) => ({ ...session, state: "waitingAnswer" })), crowd]);
    await sessionReads(page, 2);
    await loadReads(page, 2);
    const still = await rowBoxes(page);
    for (const [key, box] of Object.entries(held)) expect(still[key], `${key} while the pointer is in the list`).toEqual(box);
    expect(await groupOf(agentRow(page, "MCP tool cleanup"))).toBe("working");

    await pointerAway(page);
    const crowdRow = agentRow(page, "Eighteen hands");
    await expect(crowdRow).toBeVisible();
    expect(await groupOf(agentRow(page, "MCP tool cleanup"))).toBe("needsYou");

    // The waiting and the quiet subagent each have their own line without a press; their lead waits.
    expect(await groupOf(crowdRow)).toBe("needsYou");
    const lifted = crowdRow.getByTestId("running-subagent");
    await expect(lifted).toHaveCount(2);
    await expect.poll(async () => Promise.all((await lifted.all()).map(readable))).toEqual([expect.stringMatching(/^sub 7.*rg -n TODO docs/), expect.stringMatching(/^12.*git push origin HEAD/)]);
    await expect(crowdRow.getByTestId("running-fold")).toBeVisible();
    await expect(count(page, "subagents")).toHaveAttribute("data-count", "32");
    // Groups keep their order, each once, and no line says a test passed.
    const order = await page.getByTestId("running-group").evaluateAll((groups) => groups.map((group) => group.getAttribute("data-group") ?? ""));
    expect(order).toEqual(GROUP_ORDER.filter((key) => order.includes(key)));
    await expect(list(page)).not.toContainText(/\bpass(ed|es)?\b/i);
  });

  test("lists forty worktrees once each, and credits no file to two agents in one folder", async ({ page }) => {
    const nowMs = Date.now();
    const startedAt = Math.floor(nowMs / 1000) - 3600;
    const shared = row("feat/shared-folder", { agentProcesses: [341, 342].map((pid) => ({ pid, tool: "claudeCode", startedAt, terminal: null })) });
    const rows = [mainRow(), shared, ...Array.from({ length: 38 }, (_, index) => row(`feat/branch-${String(index + 1).padStart(2, "0")}`))];
    const sessions = [341, 342].map((pid, index) => sessionAt(nowMs, { worktreeId: "feat-shared-folder", pid, state: "replied", name: `Shared ${index + 1}`, steps: [{ words: ["git", "commit", "-m", "wip"], startedAgoS: 200, endedAgoS: 190 }] }));
    const files = [{ path: "src/owned-by-nobody.ts", changedAt: startedAt + 3500 }, { path: "src/also-nobody.ts", changedAt: startedAt + 3480 }];
    await openWorkStatus(page, rows, { "feat-shared-folder": { commits: [], uncommitted: 2, latestFile: files[0]!.path, onBase: false, files } }, { sessions, width: 1440, height: 900 });
    await expect(count(page, "worktrees")).toHaveAttribute("data-count", "40");
    for (const name of ["Shared 1", "Shared 2"]) {
      await expect(agentRow(page, name)).toBeVisible();
      await expect(agentRow(page, name)).not.toContainText("nobody.ts");
    }

    await page.getByTestId("running-worktrees-toggle").click();
    const worktrees = page.getByTestId("running-worktree-row");
    await expect(worktrees).toHaveCount(40);
    const texts = await worktrees.allTextContents();
    for (let index = 1; index <= 38; index += 1) {
      const branch = `feat/branch-${String(index).padStart(2, "0")}`;
      expect(texts.filter((text) => text.includes(branch)), `${branch} once`).toHaveLength(1);
    }
  });

  test("reads nothing and changes nothing while hidden for 60 s, and carries on when shown", async ({ page }) => {
    await page.clock.install();
    await openPictureD(page);
    await expect(count(page, "agents")).toHaveAttribute("data-count", "5");
    await loadReads(page, 2);

    await setHidden(page, true);
    // What the page sends on hiding, its switches, goes in the first second.
    await page.clock.runFor(1_000);
    const before = await bridgeCalls(page);
    await page.evaluate(() => {
      const target = window as unknown as { __runningChanges: number };
      target.__runningChanges = 0;
      const watch = new MutationObserver((records) => { target.__runningChanges += records.length; });
      for (const id of ["agents-working", "running-computer"]) {
        const element = document.querySelector(`[data-testid=${id}]`);
        if (element) watch.observe(element, { subtree: true, childList: true, attributes: true, characterData: true });
      }
    });
    for (let second = 0; second < 59; second += 1) await page.clock.runFor(1_000);
    const after = await bridgeCalls(page);
    const switches = /^work_status_(set_|pause_)/;
    const reads = after.invoked.slice(before.invoked.length).map((each) => each.command).filter((command) => !switches.test(command));
    expect(reads, "reads while hidden").toEqual([]);
    expect(after.hiddenFrames - before.hiddenFrames, "frames asked for while hidden").toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __runningChanges: number }).__runningChanges), "changes to the list and panel while hidden").toBe(0);

    await setHidden(page, false);
    await page.clock.runFor(6_000);
    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThan(after.loadSamples);
    await expect(count(page, "agents")).toHaveAttribute("data-count", "5");
  });
});

/**
 * The Library harness logs requests it has no stub for, so these tests leave the console alone:
 * what they prove is in the recorded invokes.
 */
test.describe("Running answers an Atlas conversation's command", () => {
  /** Opens picture D in the Library harness's folder with its conversation started, then Running. */
  async function openWithConversation(page: Page) {
    const picture = pictureD(Date.now(), { asks: "atlas", root: VAULT_ROOT });
    await installWorkStatusBridge(page, picture.rows, picture.activity, { over: true, root: VAULT_ROOT, sessions: picture.sessions, load: picture.load, pulse: picture.pulse });
    await page.setViewportSize({ width: 1440, height: 900 });
    await startWritingTurn(page);
    await expect.poll(() => conversationSession(page)).toMatchObject({ open: true });
    await rail(page).getByTestId("app-nav-rail-item-workStatus").click();
    await expect(count(page, "agents")).toHaveAttribute("data-count", "5");
    // Focus rests on nothing, as when the person has just looked over.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    return picture;
  }

  /** The option ids the page sent in answer to request `id`. */
  const answersTo = async (page: Page, id: number) =>
    (await bridgeCalls(page)).invoked
      .filter((each) => each.command === "acp_send")
      .map((each) => JSON.parse(String((JSON.parse(each.args) as { line?: unknown }).line ?? "{}")) as { id?: number; result?: { outcome?: { optionId?: string } } })
      .filter((line) => line.id === id && line.result)
      .map((line) => line.result!.outcome?.optionId ?? null);

  test("asks the push with what a yes does, focuses Deny, and sends that request's own allow once, once", async ({ page }) => {
    const picture = await openWithConversation(page);
    const asked = await askCommand(page, PUSH_COMMAND, picture.pushFolder);

    const waiting = page.getByTestId("running-row").filter({ has: page.getByTestId("running-ask-allow") });
    await expect(waiting).toBeVisible();
    expect(await groupOf(waiting)).toBe("needsYou");
    await expect(waiting).toContainText("Push 2 commits to origin?");
    await expect.poll(() => readable(waiting)).toContain(PUSH_COMMAND);
    await expect(waiting.getByTestId("running-ask-consequence")).toContainText("3 uncommitted files");
    await expect(waiting.getByTestId("running-ask-allow")).toHaveText("Allow once");
    await expect(waiting.getByTestId("running-ask-deny")).toHaveText("Deny");
    await expect(waiting.getByTestId("running-ask-deny")).toBeFocused();
    await expect(waiting.getByRole("button", { name: /allow|always/i })).toHaveCount(1);
    expect((await bridgeCalls(page)).commandLines).toContain(PUSH_COMMAND);

    // Two presses in one moment: the first sends, the second finds the request answered and says so.
    await waiting.getByTestId("running-ask-allow").evaluate((button) => {
      (button as HTMLElement).click();
      (button as HTMLElement).click();
    });
    await expect(list(page)).toContainText("Already answered in its conversation. Nothing was sent.");
    await expect.poll(() => answersTo(page, asked)).toEqual([`allow-once-${asked}`]);

    // The conversation's next request takes the row's place once the person leaves the list;
    // denied with one press, it says what was sent.
    await leaveList(page);
    const next = await askCommand(page, "git push origin HEAD", picture.pushFolder);
    await expect.poll(() => readable(waiting)).toContain("git push origin HEAD");
    await waiting.getByTestId("running-ask-deny").click();
    await expect(list(page)).toContainText("Denied. The agent does not do this.");
    await expect.poll(() => answersTo(page, next)).toEqual([`reject-once-${next}`]);

    // The conversation records each command as it records one its own card answered.
    await rail(page).getByTestId("app-nav-rail-item-library").click();
    const conversation = page.getByRole("region", { name: /^Conversation with/ });
    await expect(conversation.locator("p").filter({ hasText: `· ${PUSH_COMMAND}` })).toContainText("done");
    await expect(conversation.locator("p").filter({ hasText: "· git push origin HEAD" })).toContainText("you denied");
    expect(await answersTo(page, asked), "answers sent for the first request").toEqual([`allow-once-${asked}`]);
  });

  test("sends nothing after the card answered first, and opens a write in its conversation", async ({ page }) => {
    const picture = await openWithConversation(page);
    const asked = await askCommand(page, PUSH_COMMAND, picture.pushFolder);
    await expect(page.getByTestId("running-ask-deny")).toBeVisible();

    // The conversation's own card answers, then Running's Deny is pressed before its row can leave.
    await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>("[data-testid=acp-permission-allow]");
      const running = document.querySelector<HTMLElement>("[data-testid=running-ask-deny]");
      if (!card || !running) throw new Error(`the card's Allow found: ${String(Boolean(card))}; the row's Deny found: ${String(Boolean(running))}`);
      card.click();
      running.click();
    });
    await expect(list(page)).toContainText("Already answered in its conversation. Nothing was sent.");
    await expect.poll(() => answersTo(page, asked)).toEqual([`allow-once-${asked}`]);

    // A write shows the question and Open there, and no Allow; focus and pointer leave the list first,
    // since a row that arrives waits while either is in it.
    await leaveList(page);
    await askWrite(page, "wiki/architecture.md");
    const openThere = page.getByTestId("running-ask-open-there");
    await expect(openThere).toBeVisible();
    await expect(page.getByTestId("running-ask-allow")).toHaveCount(0);
    await openThere.click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.getByTestId("acp-permission-card")).toBeVisible();
  });
});
