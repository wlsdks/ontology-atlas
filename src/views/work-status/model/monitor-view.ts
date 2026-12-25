import type { ChatWaitResponse } from '@/shared/lib/agent-chat/chat-waits';
import type { ProcessesUnread } from '@/shared/lib/work-status/processes-refused';
import type { RunningAgent, RunningBoard, RunningChoice } from '@/shared/lib/work-status/signals/running-board';
import type { HandKey, TrailStep, WorktreeActivity, WorktreePulse, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';

import type { TaskSessions } from './use-task-sessions';
import type { WorktreeLoadState } from './use-worktree-load';

export type MonitorTab = 'sessions' | 'timeline' | 'resources' | 'worktrees';

/** `null`: neutral, session 6 and up. */
export type SessionHue = 1 | 2 | 3 | 4 | 5 | null;

/** Whether the open folder's map is of this repository, of another one, or missing. */
export type MapOfRepository = 'same' | 'other' | 'none';

/** What a press on a waiting row did, kept until its request leaves the board. */
export interface AskAnswer {
  choice: RunningChoice;
  response: ChatWaitResponse;
}

export interface MonitorSession {
  /** The registry's own, such as `k12`: never a pid, a name or Claude Code's id. */
  key: string;
  number: number;
  hue: SessionHue;
  agent: RunningAgent;
  /** As shown. */
  name: string;
  endedAtMs: number | null;
}

/** What the page's address says; a value outside its list was dropped. */
export interface MonitorAddress {
  tab: MonitorTab;
  session: string | null;
  unit: 'cpu' | 'memory';
  span: 5 | 15 | null;
  at: number | null;
}

export interface MonitorGo {
  /** Pushes one history entry. */
  openTab(tab: MonitorTab, to?: { session?: string | null; at?: number | null; port?: number }): void;
  /** Replaces the entry. */
  select(session: string | null): void;
  /** Replaces the entry; what `patch` leaves out stays. */
  setTimeline(patch: Partial<Omit<MonitorAddress, 'tab'>>): void;
}

export interface MonitorActions {
  answers: ReadonlyMap<string, AskAnswer>;
  /** By agent key: how to end the turn of an agent that Atlas runs itself. */
  stops: ReadonlyMap<string, () => void>;
  /** Sends the answer, and says what came of it. */
  onAnswer(waitKey: string, choice: RunningChoice): AskAnswer;
  onOpenThere(waitKey: string): void;
  /** Whether this request may take focus: only the first time it appears, with focus on nothing. */
  claimFocus(waitKey: string): boolean;
  onSeen(seenKey: string): void;
  /** The pointer or focus is in the list, so no row moves. */
  hold(held: boolean): void;
}

export interface HeldHand extends HandKey {
  knownSinceMs: number;
  steps: readonly TrailStep[];
}

/**
 * `hands` is by `${pid}:${subagent ?? 0}`. It empties when the steps are switched off, when the
 * repository changes and 10 s after the page is hidden, as Rust's own trail does.
 */
export interface StepTrailState {
  status: 'off' | 'pending' | 'read' | 'unsupported';
  hands: ReadonlyMap<string, HeldHand>;
}

/** Everything a tab of Monitor draws from; the tabs only read it. */
export interface Monitor {
  nowMs: number;
  visible: boolean;
  reading: boolean;
  root: string;
  repository: string;
  baseBranch: string | null;
  map: MapOfRepository;
  /** The Git screen, which reads the open folder's repository, opens the main checkout of this one. */
  gitOpensHere: boolean;
  platform: 'macos' | 'linux' | 'windows';
  /** Why the processes were not read, so the page cannot say who works, nor that nobody does. */
  processesUnread: ProcessesUnread | null;
  switches: { list: boolean; names: boolean; steps: boolean; pulse: boolean; load: boolean };
  sessionList: SessionListStatus;
  /** When the sessions shown were answered; 0 before any. */
  sessionsReadAtMs: number;
  /** Held while the pointer or focus is in the list. */
  board: RunningBoard;
  /** Never held, longest first. */
  waits: readonly MonitorSession[];
  /** By number. */
  sessions: readonly MonitorSession[];
  inTasks: TaskSessions;
  address: MonitorAddress;
  selected: MonitorSession | null;
  /** The port pressed in the toolbar; each press is an object of its own, so the same port can be asked for again. */
  focusPort: { port: number } | null;
  worktrees: readonly WorktreeRow[];
  activity: ReadonlyMap<string, WorktreeActivity>;
  pulse: Readonly<Record<string, WorktreePulse>> | null;
  load: WorktreeLoadState;
  trail: StepTrailState;
  go: MonitorGo;
  actions: MonitorActions;
}
