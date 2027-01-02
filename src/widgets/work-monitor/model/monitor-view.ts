import type { ChatWaitResponse } from '@/shared/lib/agent-chat/chat-waits';
import type { ProcessesUnread } from '@/shared/lib/work-status/processes-refused';
import type { RunningAgent, RunningBoard, RunningChoice } from '@/shared/lib/work-status/signals/running-board';
import type { StepTrailState } from '@/shared/lib/work-status/signals/step-trail';
import type { WorktreeActivity, WorktreePulse, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';

import type { TaskSessions } from './use-task-sessions';
import type { WorktreeLoadState } from './use-worktree-load';

export type MonitorTab = 'sessions' | 'worktrees' | 'while-closed';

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
  /** Per 20 s, also after it ended. */
  toolUsesPer20s: RunningAgent['toolUsesPer20s'];
  /** Every worktree it was seen at work in since the page began to look. */
  workedIn: readonly string[];
}

/** What the page's address says; a value outside its list was dropped. */
export interface MonitorAddress {
  tab: MonitorTab;
  session: string | null;
  /** The open task, or `new`; only beside no place, and `null` until Work has said it. */
  task: string | null;
}

export interface MonitorGo {
  /** Pushes one history entry. */
  openTab(tab: MonitorTab, to?: { session?: string | null }): void;
  /** Leaves the entry on show for Back to find: what is opened next is written into a new one at the same address. */
  step(): void;
  /** Replaces the entry. */
  select(session: string | null): void;
  /** Says which task is open, for Back and Forward to find; replaces the entry. */
  nameTask(task: string): void;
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
}

/** Everything a tab of Monitor draws from; the tabs only read it. */
export interface Monitor {
  nowMs: number;
  visible: boolean;
  reading: boolean;
  root: string;
  baseBranch: string | null;
  /** Git answered, and named no branch the work goes into. */
  hasNoBase: boolean;
  /** `null` while it is not known. */
  hasRemote: boolean | null;
  map: MapOfRepository;
  platform: 'macos' | 'linux' | 'windows';
  /** Why the processes were not read, so the page cannot say who works, nor that nobody does. */
  processesUnread: ProcessesUnread | null;
  switches: { list: boolean; names: boolean; steps: boolean; words: boolean; pulse: boolean; load: boolean };
  sessionList: SessionListStatus;
  /** When the sessions shown were answered; 0 before any. */
  sessionsReadAtMs: number;
  board: RunningBoard;
  /** Longest first. */
  waits: readonly MonitorSession[];
  /** By number. */
  sessions: readonly MonitorSession[];
  inTasks: TaskSessions;
  address: MonitorAddress;
  selected: MonitorSession | null;
  worktrees: readonly WorktreeRow[];
  activity: ReadonlyMap<string, WorktreeActivity>;
  /** Has one worktree read at the next look, ahead of the others: a person waits for it. */
  readNext: (worktreeId: string) => void;
  pulse: Readonly<Record<string, WorktreePulse>> | null;
  load: WorktreeLoadState;
  trail: StepTrailState;
  go: MonitorGo;
  actions: MonitorActions;
}
