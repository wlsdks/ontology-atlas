import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import type { Monitor, MonitorSession, SessionHue } from './monitor-view';
import { LOAD_PENDING } from './use-worktree-load';

export const FIXTURE_NOW_MS = 1_766_400_000_000;

const HUES: readonly SessionHue[] = [1, 2, 3, 4, 5];

/** One working session by its number, started an hour ago in a worktree of its own. */
export function sessionOf(number: number, agent: Partial<RunningAgent> = {}, session: Partial<Omit<MonitorSession, 'agent'>> = {}): MonitorSession {
  const pid = agent.pid ?? 300 + number;
  const branch = `feat/sample-${number}`;
  const worktreeId = `feat-sample-${number}`;
  const startedAtMs = FIXTURE_NOW_MS - 3_600_000;
  const name = `Sample session ${number}`;
  return {
    key: `k${number}`,
    number,
    hue: HUES[number - 1] ?? null,
    name,
    endedAtMs: null,
    toolUsesPer20s: agent.toolUsesPer20s ?? [],
    workedIn: agent.worktreeIds ?? [worktreeId],
    ...session,
    agent: {
      key: `agent:${pid}`,
      tool: 'claudeCode',
      pid,
      startedAtMs,
      isListed: true,
      goesOn: false,
      name,
      terminal: null,
      branch,
      worktreeId,
      folder: `/sample/repo/.claude/worktrees/${worktreeId}`,
      isVisitor: false,
      worktreeIds: [worktreeId],
      group: 'working',
      state: 'working',
      liftedBy: null,
      activity: 'active',
      lastSignAtMs: FIXTURE_NOW_MS,
      line: { kind: 'noStep', sinceMs: null },
      ask: null,
      allSubagents: [],
      background: [],
      sharesWith: [],
      model: null,
      recent: [],
      contextTokens: null,
      answeredAtMs: null,
      toolUsesPer20s: [],
      heardFrom: [],
      seenKey: null,
      ...agent,
    },
  };
}

/** Monitor for a test: one working session on Sessions, every switch on, no load sample yet. */
export function monitorOf(overrides: Partial<Monitor> = {}): Monitor {
  const session = sessionOf(1);
  return {
    nowMs: FIXTURE_NOW_MS,
    visible: true,
    reading: false,
    root: '/sample/repo',
    baseBranch: 'main',
    hasNoBase: false,
    hasRemote: true,
    map: 'none',
    platform: 'macos',
    processesUnread: null,
    switches: { list: true, names: true, steps: true, words: true, pulse: true, load: true },
    sessionList: 'read',
    sessionsReadAtMs: 0,
    board: { groups: [{ key: 'working', agents: [session.agent] }], counts: { agents: 1, subagents: 0, worktrees: 1 } },
    waits: [],
    sessions: [session],
    inTasks: { board: { groups: [], counts: { agents: 0, subagents: 0, worktrees: 0 } }, sessions: [] },
    address: { tab: 'sessions', session: null, task: null },
    selected: null,
    worktrees: [],
    activity: new Map(),
    readNext: () => {},
    pulse: null,
    load: LOAD_PENDING,
    trail: { status: 'pending', hands: new Map() },
    go: { openTab: () => undefined, select: () => undefined, nameTask: () => undefined, step: () => undefined },
    actions: {
      answers: new Map(),
      stops: new Map(),
      onAnswer: (_waitKey, choice) => ({ choice, response: 'sent' }),
      onOpenThere: () => undefined,
      claimFocus: () => false,
      onSeen: () => undefined,
    },
    ...overrides,
  };
}
