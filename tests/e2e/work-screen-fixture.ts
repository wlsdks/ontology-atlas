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
    session: `session-of-${id}`,
    repository: REPO_ROOT,
    title: sample.name,
    name: null,
    branch: sample.branch,
    folder: `${REPO_ROOT}/.claude/worktrees/${id}`,
    account: null,
    commit: "a".repeat(40), baseGone: null,
    startedAt: nowMs - 3_600_000 + sample.pid * 1_000,
    phase: { is: "ready" },
    leftBefore: [],
    setUp: null,
    terminals: [{ id: `terminal-${sample.pid}`, kind: "claude", isRunning: true, agent: { is: "running" } }],
    canContinue: false,
    holdsMessage: false,
    conversationNotFound: false,
    otherConversation: null,
    place: null,
    isKept: true,
    fromEarlierRun: null,
    unsent: null,
    ...patch,
  };
};

/** A task an earlier run of Atlas started: no terminal is left, and Continue goes on. */
export const stoppedTaskOf = (nowMs: number, sample: SampleSession): StartedTask => taskOf(nowMs, sample, { terminals: [], canContinue: true });

export const workRows = (page: Page) => page.getByTestId("work-row");
export const workRowOf = (page: Page, name: string) => workRows(page).filter({ hasText: name });
/** An agent the person started in a terminal of their own, in the folded list at the foot. */
export const elsewhereRowOf = (page: Page, name: string) => page.getByTestId("work-elsewhere-list").getByRole("button").filter({ hasText: name });

/** Unfolds the agents started elsewhere and opens the one called `name` beside the list. */
export async function openElsewhere(page: Page, name: string) {
  const fold = page.getByTestId("work-elsewhere");
  if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
  await elsewhereRowOf(page, name).click();
}

