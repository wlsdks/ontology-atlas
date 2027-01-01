import type { Page } from "@playwright/test";

import type { AgentStanding, TaskEnd } from "../../src/shared/contract/task-asks";

import { monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { openWorkStatus, type OpenOptions } from "./work-status-bridge";

export const MINUTE_MS = 60_000;

export interface RestingWork {
  branch: string;
  name: string;
  /** Minutes since its last turn ended; `null` while it works. */
  endedAgo: number | null;
  isUnread?: boolean;
  failed?: boolean;
  /** Not committed. */
  files?: number;
  /** Not merged. */
  commits?: number;
}

const idOf = (branch: string) => branch.replaceAll("/", "-");

/** Work with the tasks of each project, by its folder, and the page's clock standing at `nowMs`. The first project is the one in front. */
export async function openResting(page: Page, projects: Record<string, readonly RestingWork[]>, options: Pick<OpenOptions, "locale" | "width" | "height"> = {}) {
  const nowMs = Date.now();
  await page.clock.setFixedTime(nowMs);
  const works = Object.entries(projects).flatMap(([root, those]) => those.map((work) => ({ ...work, root }))).map((work, index) => ({ ...work, pid: 701 + index, id: idOf(work.branch) }));
  const sampleOf = ({ branch, name, pid, endedAgo, failed, files = 0, commits = 0 }: (typeof works)[number]): SampleSession => inAtlas({
    branch, name, pid, state: endedAgo === null ? "working" : failed ? "failed" : "replied",
    steps: [{ words: ["pnpm", "test"], startedAgoS: (endedAgo ?? 0) * 60 + 60, endedAgoS: (endedAgo ?? 0) * 60 + 5 }],
    files: Array.from({ length: files }, (_, index) => [`src/part-${index + 1}.tsx`, 60 * (index + 1)]),
    commits: Array.from({ length: commits }, (_, index) => `small fix ${index + 1}`),
  });
  const [root, ...beside] = Object.keys(projects);
  const world = monitorWorld(nowMs, works.filter((work) => work.root === root).map(sampleOf), root);
  const ends = works.flatMap(({ id, pid, endedAgo, isUnread, failed }): TaskEnd[] => (endedAgo === null ? [] : [{
    task: id, report: "no", checks: null,
    came: { id: `end-${pid}`, at: new Date(nowMs - endedAgo * MINUTE_MS).toISOString(), how: failed ? { kind: "before-its-end", why: "failed" } : { kind: "at-rest", stillRuns: "nothing" }, told: { kind: "words", text: "Done.", whole: "yes" }, settled: isUnread ? "not" : "read", since: "nothing", lastEnded: null },
  }]));
  const standings = works.map(({ id, pid, endedAgo }): AgentStanding => ({ task: id, terminal: `terminal-${pid}`, hears: "yes", stands: endedAgo === null ? "works" : "answered", turnEndedAt: endedAgo === null ? null : new Date(nowMs - endedAgo * MINUTE_MS).toISOString() }) as AgentStanding);
  const tasks = works.map((work, index) => taskOf(nowMs, sampleOf(work), { repository: work.root, name: work.name, folder: `${work.root}/.claude/worktrees/${work.id}`, startedAt: nowMs - (index + 1) * MINUTE_MS - (work.endedAgo ?? 0) * MINUTE_MS }));
  await page.addInitScript((added) => localStorage.setItem("work-list-added", JSON.stringify(added)), beside);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", root, sessions: world.sessions, tasks, ends, standings, ...options });
  /** So many minutes after the page opened, once the list has looked at its clock again. */
  return { later: (minutes: number) => page.clock.setFixedTime(nowMs + minutes * MINUTE_MS) };
}
