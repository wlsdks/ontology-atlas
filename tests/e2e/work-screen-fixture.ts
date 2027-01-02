import type { Page } from "@playwright/test";

import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";

import type { SampleSession } from "./monitor-sessions-fixture";
import { REPO_ROOT } from "./work-status-bridge";

/** Claude Code in a terminal Atlas holds: Monitor names no terminal program for it. */
export const inAtlas = (sample: SampleSession): SampleSession => ({ ...sample, terminal: null });

/** The task that was started for `sample`, in the worktree `monitorWorld` gives it, with its agent running. */
export const taskOf = (nowMs: number, sample: SampleSession, patch: Partial<StartedTask> = {}): StartedTask => {
  const id = sample.branch.replaceAll("/", "-");
  return {
    id,
    program: "claude",
    session: `session-of-${id}`,
    repository: REPO_ROOT,
    title: sample.name,
    name: null,
    branch: sample.branch,
    folder: `${REPO_ROOT}/.claude/worktrees/${id}`,
    account: null,
    model: null,
    rules: null,
    commit: "a".repeat(40), baseGone: null,
    startedAt: nowMs - 3_600_000 + sample.pid * 1_000,
    phase: { is: "ready" },
    leftBefore: [],
    setUp: null,
    terminals: [{ id: `terminal-${sample.pid}`, kind: "agent", isRunning: true, agent: { is: "running" }, told: null }],
    canContinue: false,
    holdsMessage: false,
    conversationNotFound: false,
    otherConversation: null,
    place: null,
    tidied: null,
    isKept: true,
    isWithoutAgent: false,
    otherAgent: null,
    fromEarlierRun: null,
    unsent: null,
    cutOff: null,
    ...patch,
  };
};

/** A task an earlier run of Atlas started: no terminal is left, and Continue goes on. */
export const stoppedTaskOf = (nowMs: number, sample: SampleSession): StartedTask => taskOf(nowMs, sample, { terminals: [], canContinue: true });

/** The tasks, and the agents of other terminals that wait for the person, which stand among them. */
export const workRows = (page: Page) => page.locator('[data-testid="work-row"]:not([data-testid="work-elsewhere"] *)');
export const workRowOf = (page: Page, name: string) => workRows(page).filter({ hasText: name });
/** The agents the person started in terminals of their own, under the tasks. */
export const elsewhereRows = (page: Page) => page.getByTestId("work-elsewhere").getByTestId("work-row");
export const elsewhereRowOf = (page: Page, name: string) => elsewhereRows(page).getByRole("button").filter({ hasText: name });

/** Opens the agent called `name`, of another terminal, beside the list. */
export const openElsewhere = (page: Page, name: string) => elsewhereRowOf(page, name).click();

