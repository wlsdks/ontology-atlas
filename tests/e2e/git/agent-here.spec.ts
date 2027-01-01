import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { branchLike, refsWith } from "../../helpers/repository-refs";
import { FIT_LOCALES } from "../locales";
import { installGitBridge, ORDER_EDITED, sideRow, type GitAnswers } from "./git-bridge";
import { answerRepository, recordedChanges } from "./repository-answers";

/**
 * The line beside the branch that says a Claude Code session is in this folder: what it says for each
 * answer Rust recorded, that it never covers or cuts anything in the bar, where it leads, and that
 * Rust is asked nothing while the window is hidden, another screen is open or the read is switched off.
 */

interface Answer {
  readSerial: number;
  openWorktreeId?: string;
  sessions?: { state: string; worktreeId: string }[];
}

const RECORDED = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../fixtures/git-screen/git_agents_here.json"), "utf8")) as { case: string; answer: Answer | null }[];

const recorded = (name: string): Answer | null => {
  const found = RECORDED.find((call) => call.case === name);
  if (!found) throw new Error(`no recorded answer called ${name}`);
  return found.answer;
};

const SESSION_LIST_READ = "atlas.workStatus.sessionListRead";
const LONG_BRANCH = "feature/checkout-settlement-report-with-a-very-long-name-that-goes-on-and-on-2026-12-22";

interface AgentWindow {
  __agentAnswer: Answer | null | "refused";
  __agentAsks: { vaultPath: string; readSerial: number | null }[];
  __sessionSwitches: { command: string; on: boolean }[];
}

/** Rust's side of the line: `git_agents_here` answers what the test set last, and every ask and switch is kept. */
async function installAgents(page: Page, first: Answer | null, git: GitAnswers = {}): Promise<void> {
  await installGitBridge(page, { ...git, status: { branch: "fix/walk-seams", ahead: 99, changedCount: 1, changes: ORDER_EDITED, ...git.status } });
  await page.addInitScript((answer) => {
    const held = window as unknown as AgentWindow;
    held.__agentAnswer = answer;
    held.__agentAsks = [];
    held.__sessionSwitches = [];
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
    const fallback = internals.invoke.bind(internals);
    internals.invoke = async (command, args) => {
      if (command === "git_agents_here") {
        held.__agentAsks.push(args as AgentWindow["__agentAsks"][number]);
        if (held.__agentAnswer === "refused") throw new Error("the runtime refused the ask");
        return held.__agentAnswer;
      }
      if (command.startsWith("work_status_set_")) {
        held.__sessionSwitches.push({ command, on: (args as { on: boolean }).on });
        return null;
      }
      return fallback(command, args);
    };
  }, first);
}

async function openGit(page: Page, locale = "en"): Promise<void> {
  await mountDesktopVault(page, locale);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
}

const line = (page: Page) => page.getByTestId("git-agent-here");
const asks = (page: Page) => page.evaluate(() => (window as unknown as AgentWindow).__agentAsks);
const switches = (page: Page) => page.evaluate(() => (window as unknown as AgentWindow).__sessionSwitches);
const answerWith = (page: Page, answer: Answer | null | "refused") =>
  page.evaluate((next) => {
    (window as unknown as AgentWindow).__agentAnswer = next;
  }, answer);
const hide = (page: Page, hidden: boolean) =>
  page.evaluate((isHidden) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (isHidden ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

test("what holds the acts back is said in its own words, and none seen, an idle or ended session or a refused ask says nothing", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await installAgents(page, recorded("working"));
  await openGit(page);
  await expect(line(page)).toHaveAccessibleName("Claude Code is working here");
  const said: [string, string][] = [
    ["waiting", "Claude Code is waiting for you"],
    ["waiting for an answer", "Claude Code is waiting for you"],
    ["several", "2 agent sessions, 1 waiting for you"],
  ];
  const top = (await line(page).boundingBox())!.y;
  for (const [name, words] of said) {
    await answerWith(page, recorded(name));
    await page.clock.runFor(2_500);
    await expect(line(page), name).toHaveAccessibleName(words);
    // With a dot or without one, the words stay on the branch's line.
    expect((await line(page).boundingBox())!.y, name).toBeCloseTo(top, 1);
  }
  const several = recorded("several")!;
  await answerWith(page, { ...several, sessions: several.sessions!.map((session) => ({ ...session, state: "working" })) });
  await page.clock.runFor(2_500);
  await expect(line(page)).toHaveAccessibleName("3 agent sessions here");
  // An answer that nothing changed, or none because a read runs, leaves the words standing.
  for (const name of ["unchanged", "switched off, or another read runs"]) {
    await answerWith(page, recorded(name));
    await page.clock.runFor(2_500);
    await expect(line(page), name).toHaveAccessibleName("3 agent sessions here");
  }
  // One that is merely open holds no act back.
  for (const gone of [recorded("ended"), recorded("replied"), recorded("failed"), "refused"] as const) {
    await answerWith(page, recorded("working"));
    await page.clock.runFor(2_500);
    await expect(line(page)).toBeVisible();
    await answerWith(page, gone);
    await page.clock.runFor(2_500);
    await expect(line(page)).toHaveCount(0);
  }
});

test("a session in another folder marks that folder's branch, and never says that it is here", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await installAgents(page, { readSerial: 1, openWorktreeId: "main", sessions: [{ state: "open", worktreeId: "held" }, { state: "waiting", worktreeId: "held" }, { state: "working", worktreeId: "held" }, { state: "working", worktreeId: "not listed" }] });
  const hash = "a".repeat(40);
  await answerRepository(page, {
    changes: [recordedChanges("nothing changed")],
    refs: refsWith({
      head: { kind: "branch", name: "fix/walk-seams", hash },
      branches: [branchLike("fix/walk-seams", hash, { isCurrent: true }), branchLike("main", hash), branchLike("docs/held", hash, { openIn: "/work/held", openInWorktreeId: "held" }), branchLike("docs/unknown", hash, { openIn: "/work/unknown" })],
      worktrees: [{ id: "main", path: "/work/here", folderName: "here", branch: "fix/walk-seams", hash, isThis: true, isMissing: false }, { id: "held", path: "/work/held", folderName: "held", branch: "docs/held", hash, isThis: false, isMissing: false }],
    }),
  });
  await openGit(page);
  const agents = page.locator("[data-side-agent]");
  // Of several sessions on a branch the most pressing one is said.
  await expect(sideRow(page, "branch:docs/held")).toContainText("Waits");
  await expect(agents).toHaveCount(1);
  await expect(line(page)).toHaveCount(0);
  await sideRow(page, "branch:docs/held").click();
  await expect(page.getByTestId("git-place-agent")).toHaveText("An agent waits for your answer");
  await answerWith(page, { readSerial: 2, openWorktreeId: "main", sessions: [{ state: "working", worktreeId: "main" }] });
  await expect(line(page)).toHaveAccessibleName("Claude Code is working here");
  await expect(page.getByTestId("git-band-facts")).toContainText("Working");
  await expect(agents).toHaveCount(1);
});

test("the branch that waits for the person stands first, then those being worked on, and each stands once", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const states = ["open", "working", "waiting", "working", "open", "waiting", "open"] as const;
  await installAgents(page, { readSerial: 1, openWorktreeId: "main", sessions: states.map((state, i) => ({ state, worktreeId: `w${i}` })) });
  const hash = "a".repeat(40);
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 20, 20 - hour)).toISOString();
  await answerRepository(page, {
    changes: [recordedChanges("nothing changed")],
    refs: refsWith({
      head: { kind: "branch", name: "fix/walk-seams", hash },
      branches: [branchLike("fix/walk-seams", hash, { isCurrent: true }), branchLike("main", hash), ...states.map((_, i) => branchLike(`feat/${i}`, hash, { committedAt: at(i), openIn: `/work/w${i}`, openInWorktreeId: `w${i}` })), branchLike("feat/quiet", hash, { committedAt: at(-1) })],
    }),
    past: { defaultBranch: "main", against: "main", commits: { "fix/walk-seams": 1, "feat/quiet": 2, ...Object.fromEntries(states.map((_, i) => [`feat/${i}`, i])) }, likelyKept: [] },
  });
  await openGit(page);
  const rows = page.locator('[data-side-list="branches"] [data-side]');
  const keys = () => rows.evaluateAll((all) => all.map((row) => row.getAttribute("data-side")));
  await expect.poll(keys).toEqual(["branches", "branch:feat/2", "branch:feat/5", "branch:feat/1", "branch:feat/3", "branch:main", "branch:feat/quiet", "branches/elsewhere"]);
  await expect(sideRow(page, "branch:feat/2")).toContainText("Waits2 commits are not in main");
  await sideRow(page, "branches/elsewhere").click();
  await expect(sideRow(page, "branch:feat/6"), "an agent that is only open holds nothing back").not.toContainText("Open");
  const all = await keys();
  expect(new Set(all).size, "each once").toBe(all.length);
});

test("a press opens Work, and the keyboard hears what Atlas cannot see", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installAgents(page, recorded("waiting"));
  await openGit(page);
  // Chromium shows focus rings, and so the hint, only after a key was the last input.
  await page.keyboard.press("Tab");
  await line(page).focus();
  await expect(page.getByRole("tooltip").filter({ hasText: "Switch, New branch, Stash and Pop wait" }).filter({ hasText: "Others may be working here too." }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/en\/work-status\/$/);
});

test("nothing is asked while the window is hidden, or once another screen is open", async ({ page }) => {
  await page.clock.install();
  await installAgents(page, recorded("working"));
  await openGit(page);
  await expect(line(page)).toBeVisible();
  const first = (await asks(page))[0];
  expect(first).toEqual({ vaultPath: expect.any(String), readSerial: null });

  await hide(page, true);
  const whenHidden = (await asks(page)).length;
  await page.clock.runFor(60_000);
  expect(await asks(page), "asked while hidden").toHaveLength(whenHidden);

  await hide(page, false);
  await expect.poll(async () => (await asks(page)).length).toBeGreaterThan(whenHidden);
  expect((await asks(page)).at(-1), "an ask says which answer it holds").toMatchObject({ readSerial: recorded("working")!.readSerial });

  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-bar")).toHaveCount(0);
  const whenLeft = (await asks(page)).length;
  await page.clock.runFor(60_000);
  expect(await asks(page), "asked from another screen").toHaveLength(whenLeft);
});

test("with the read switched off nothing is asked, and no other session switch is told", async ({ page }) => {
  await page.clock.install();
  await installAgents(page, recorded("working"));
  await page.addInitScript((key) => localStorage.setItem(key, "off"), SESSION_LIST_READ);
  await openGit(page);
  await page.clock.runFor(60_000);
  expect(await asks(page)).toEqual([]);
  await expect(line(page)).toHaveCount(0);
  // The branch's line also has the open worktree watched, and the shell reads the computer's load: neither reads sessions.
  const told = (await switches(page)).filter(({ command }) => command !== "work_status_set_file_pulse" && command !== "work_status_set_load");
  // The development server runs an effect twice, so the one switch may be told twice.
  expect(told).toContainEqual({ command: "work_status_set_agent_sessions_read", on: false });
  expect(new Set(told.map((each) => JSON.stringify(each))).size).toBe(1);
});

test("the agent stands in the bar's own form: its mark level with the icons, its words with the names", async ({ page }) => {
  await installAgents(page, recorded("working"));
  await openGit(page);
  const middles = (part: string) => page.getByTestId("git-bar").locator(part).evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).filter(({ width }) => width > 0).map(({ top, bottom }) => Math.round((top + bottom) / 2)));
  expect(new Set(await middles('[data-testid="git-fetch"] > span:first-child, [data-testid="git-agent-here"] > span:first-child')).size).toBe(1);
  expect(new Set(await middles('[data-testid="git-fetch"] [data-press-label], [data-testid="git-agent-here"] [data-press-label]')).size).toBe(1);
});

for (const state of ["waiting", "several"]) {
  for (const locale of FIT_LOCALES) {
    test(`a short branch and the line stand whole at 1040 (${locale}, ${state})`, async ({ page }) => {
      await page.setViewportSize({ width: 1040, height: 720 });
      await installAgents(page, recorded(state), { prePushHook: true });
      await openGit(page, locale);
      await expect(line(page)).toBeVisible();
      expect(await line(page).evaluate((words) => words.scrollWidth - words.clientWidth), "the line is cut").toBeLessThanOrEqual(0);
      await expect(line(page)).toBeInViewport({ ratio: 0.99 });
      expect(await page.getByTestId("git-branch").evaluate((name) => [...name.querySelectorAll(".truncate")].some((part) => part.scrollWidth > part.clientWidth)), "the name is cut").toBe(false);
    });
  }
}

for (const width of [1040, 1100, 1440, 2400]) {
  for (const locale of FIT_LOCALES) {
    test(`the line, the branch and every fact stand whole and apart (${locale}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installAgents(page, recorded("waiting"), { prePushHook: true, fetchedMinutesAgo: 12, status: { branch: LONG_BRANCH } });
      await openGit(page, locale);
      await expect(line(page)).toBeVisible();
      const read = await page.evaluate(() => {
        const shown = (el: Element) => el.getClientRects().length > 0;
        const parts = [
          ...document.querySelectorAll('[data-page-title], [data-testid="git-branch"], [data-testid="git-agent-here"], [data-fact="skips-hook"], [data-testid="git-sync"], [data-testid="git-branch-acts"], [data-testid="git-auto-pull"]'),
        ].filter(shown);
        const boxes = parts.map((el) => el.getBoundingClientRect());
        const covered = boxes.flatMap((one, at) =>
          boxes.slice(at + 1).flatMap((two, after) =>
            one.left < two.right - 0.5 && two.left < one.right - 0.5 && one.top < two.bottom - 0.5 && two.top < one.bottom - 0.5
              ? [`${parts[at]!.textContent} / ${parts[at + 1 + after]!.textContent}`]
              : [],
          ),
        );
        const agent = document.querySelector('[data-testid="git-agent-here"]')!;
        return {
          covered,
          cut: [agent, ...document.querySelectorAll('[data-testid="git-bar"] [data-fact="skips-hook"], [data-testid="git-bar"] [data-press-label]')].filter(shown).filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
          past: boxes.filter((box) => box.right > innerWidth).length,
          facts: [...document.querySelectorAll('[data-testid="git-bar"] [data-fact]')].filter(shown).map((el) => (el as HTMLElement).dataset.fact),
        };
      });
      expect(read.covered, "one part of the bar covers another").toEqual([]);
      expect(read.cut, "words are cut off").toEqual([]);
      expect(read.past, "parts past the window's edge").toBe(0);
      // A folded sidebar leaves the branch and its one fact to the bar, and the pre-push hook to the hint of Push.
      expect(read.facts).toEqual(width < 1360 ? ["commits"] : ["skips-hook"]);
    });
  }
}

/** About a dozen letters: enough to tell one branch from another. */
const LEAST_NAME_PX = 84;

for (const width of [1040, 1120, 1280]) {
  for (const locale of FIT_LOCALES) {
    test(`the branch keeps its name beside the open right panel (${locale}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await installAgents(page, recorded("waiting"), { prePushHook: true, fetchedMinutesAgo: 12, status: { branch: LONG_BRANCH } });
      await openGit(page, locale);
      const whole = await page.getByTestId("git-bar").evaluate((bar) => bar.clientWidth);
      await page.getByTestId("moru").click();
      await expect.poll(() => page.getByTestId("git-bar").evaluate((bar) => bar.clientWidth)).toBeLessThan(whole - 200);
      await expect.poll(() => page.getByTestId("git-branch").evaluate((name) => [...name.querySelectorAll(".truncate")].reduce((sum, part) => sum + part.clientWidth, 0))).toBeGreaterThan(LEAST_NAME_PX);
      const past = await page.getByTestId("git-bar").evaluate((bar) => [...bar.querySelectorAll("button")].filter((press) => press.getClientRects().length > 0 && press.getBoundingClientRect().right > bar.getBoundingClientRect().right + 0.5).map((press) => press.textContent));
      expect(past, "a press past the bar's edge").toEqual([]);
    });
  }
}

test("a session that comes and goes moves nothing but the end of the branch name", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1040, height: 720 });
  await installAgents(page, recorded("ended"), { prePushHook: true, status: { branch: LONG_BRANCH } });
  await openGit(page);
  const places = () =>
    page.evaluate(() =>
      ['[data-testid="git-sync"]', '[data-testid="git-push"]', '[data-testid="git-side-open"]'].map((part) => {
        const box = document.querySelector(part)!.getBoundingClientRect();
        return [box.left, box.top];
      }),
    );
  const opener = async () => (await places())[2];
  const before = await places();
  await answerWith(page, recorded("waiting"));
  await page.clock.runFor(2_500);
  await expect(line(page)).toBeVisible();
  expect(await opener()).toEqual(before[2]);
  // Within half a pixel: the words beside it end on parts of one.
  const [left, top] = (await places())[0]!;
  expect(Math.abs(left! - before[0]![0]!)).toBeLessThan(0.5);
  expect(top).toBe(before[0]![1]);
  const branch = page.getByTestId("git-branch");
  expect(await branch.evaluate((name) => [...name.querySelectorAll(".truncate")].some((part) => part.scrollWidth > part.clientWidth)), "the name is cut").toBe(true);
  await branch.hover();
  await page.clock.runFor(400);
  await expect(page.locator('.atlas-tooltip > [data-testid="git-branch-hint"]')).toContainText(LONG_BRANCH);
  await page.mouse.move(700, 600);
  // Spoken as one name: the two drawn pieces alone would put a space inside it.
  expect(await page.getByTestId("git-branch").ariaSnapshot()).toContain(`button "${LONG_BRANCH}`);
  await answerWith(page, { ...recorded("ended")!, readSerial: 99 });
  await page.clock.runFor(2_500);
  await expect(line(page)).toHaveCount(0);
  expect(await places()).toEqual(before);
});
