import type { RequestAuthor } from '@/shared/contract/acp';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';

import type { AcpEvent, AcpSessionStatus } from './conversation/acp-events';
import type { InvestigationSendGuard } from './investigation/guard';
import type { ReportedPlan } from './investigation/reported-plan';
import type { AcpAutoDecision, PendingPermission } from './permissions/ask-permission';
import type { AcpPermissionRequest } from './permissions/permission-request';
import type { AcpSessionChoices } from './session-choices/acp-session-choices';
import type { AcpSlashCommand } from './session-choices/slash-commands';
import type { AcpSessionSummary } from './session-summaries';
import type { SessionTalk } from './talk/session-talk';
import type { TaskBaselineCaptureResult } from './tauri-task-baseline';
import type { AcpTurnCompletion, AcpTurnStart } from './turns/acp-turn';

export interface UseAcpSessionOptions {
  runtimeId: string;
  /** The agent's name as the conversation shows it; usage figures carry it to the rail. */
  runtimeLabel?: string;
  vaultRoot: string | null;
  mcpServers?: unknown[];
  /** Read as a session opens and added after `mcpServers`: for a caller that outlives the screens where the servers change. */
  readMoreServers?: () => Promise<unknown[]>;
  approvalSettleMs?: number;
  onWorkReceipt?: (receipt: AcpWorkReceipt) => void;
  onTurnStarted?: (turn: AcpTurnStart) => ((turn: AcpTurnCompletion) => void | Promise<void>) | null;
  captureTaskBaseline?: (turn: AcpTurnStart) => Promise<TaskBaselineCaptureResult>;
  /** Each turn starts with a snapshot, so the panel can list what the conversation changed and undo it. */
  undoableTurns?: boolean;
  /** A note allows without a card, `{ reject }` refuses, null asks. Ontology writes never come here. */
  autoDecide?: (request: AcpPermissionRequest) => AcpAutoDecision | Promise<AcpAutoDecision>;
  /** Asked once as a turn starts; a read-only turn stays so for its whole life and none of its writes is answered without a person. */
  turnReadOnly?: (turn: AcpTurnStart) => boolean;
  /** The screen's own setting that each write asks, for the whole conversation. Held where a conversation runs in a terminal. */
  asksEachWrite?: boolean;
  /** Whether each write of this turn asks, where it is not read-only. Held as `asksEachWrite` is. */
  turnAsksEachWrite?: (turn: AcpTurnStart) => boolean;
  /** Whether a write lies outside what the screen's work is about. A line on the card says so, and it decides nothing. */
  isOutsidePlace?: (request: AcpPermissionRequest) => boolean;
  turnOutlivesScreen?: (turn: AcpTurnStart) => boolean;
  onToolSettled?: (toolCallId: string, status: string) => void;
  systemPromptAppendix?: string | null;
  resumeLatest?: boolean;
  /**
   * With `resumeLatest`: the conversation the first start opens instead of the latest. One the agent
   * no longer lists gives way to the latest; one it lists and cannot load, to a blank one.
   * Without it: this conversation or a blank one that says so, never another.
   */
  resumeFirst?: string | null;
  /** Its conversations are never the folder's latest for another panel. */
  standsApart?: boolean;
  /** The job whose conversation this is, by which it is found again. */
  job?: string | null;
  /** No screen shows it, or its dock is closed: its agent ends after ten minutes at rest, never while a command it started runs. */
  putAway?: boolean;
  /** With `putAway`: it was at rest when its screen was left, so the agent need not wait the ten minutes. */
  leftAtRest?: boolean;
  /** On show, while another conversation is about to work in its folder: what it left running is told, and it stays. */
  isFolderWanted?: boolean;
  /** The agent ended without the person being asked: a command it had started ended with it or, where that is not `known`, may have. */
  onWorkEnded?: (known: boolean) => void;
  /** An unattended caller leaves it off: none of its writes applies without a card, and it keeps the adapter's own model. */
  rememberChoices?: boolean;
  /**
   * Starts the conversation for one workarounds fix (decision ba95a928): `vaultRoot` is then that fix's
   * worktree, edits inside its folders apply without a card, and its commands run in the agent's own
   * sandbox when Atlas can start it that way (`acpFixAgentStart`); otherwise each asks.
   */
  fixId?: string | null;
  /** This chat shows what the agent does in the person's apps, with a Stop. Read as an agent starts. */
  mayHaveHand?: boolean;
  /** Asked as a request goes: it is none of the person's own, so the agent uses none of their apps for it. */
  isHandWithheld?: () => boolean;
  /** Another conversation holds the folder, which has one agent: until it lets go, nothing here starts one. */
  folderHeld?: boolean;
}

/**
 * `shown`: the one line the transcript shows for a request the app wrote in full; whether it went.
 * `take`: asked as the transcript takes the request, so whoever wrote it need not keep it; false where
 * its words went back to the person, and then nothing is sent.
 * `giveBack`: the agent turned out to rest, so whoever wrote the request keeps it for the next one. Only
 * the app can end an agent under a request; one that the page holds itself is looked at before `take`.
 */
export type SendRequest = (text: string, shown?: string, author?: RequestAuthor, take?: () => boolean, giveBack?: (to?: 'box') => void) => Promise<boolean>;

/**
 * Why the agent of a conversation left at rest stays: a command it started runs, or `perhaps` one
 * does where that cannot be told. `commands` are the ones known by name. `end` ends the agent for a
 * person who was told so; `look` asks again, and lets it go once nothing runs.
 */
export interface StaysFor {
  work: 'running' | 'perhaps';
  commands: readonly string[];
  end: () => void;
  look: () => void;
}

/** One conversation of an agent, as a screen draws and steers it. */
export interface HeldSession {
  status: AcpSessionStatus;
  /** No agent runs and none starts until `reopen`; to the person the conversation is as ready as before. */
  resting: boolean;
  sessionId: string | null;
  /** An agent runs for this conversation now. */
  isUp: boolean;
  /** `null` where it does not run in a terminal. */
  talk: SessionTalk | null;
  agentPid: number | null;
  staysFor: StaysFor | null;
  lastTurnUpdateAt: number | null;
  events: AcpEvent[];
  activeTurnReadOnly: boolean;
  activeTurnOutlivesScreen: boolean;
  turnStopping: boolean;
  error: string | null;
  /** The last Try again ended in the trouble it was meant to end. */
  failedAgain: boolean;
  slashCommands: AcpSlashCommand[];
  diagnostics: readonly string[];
  /** `mb` is null until the first notice, as the total is unknown. */
  download: { mb: number | null } | null;
  pending: PendingPermission | null;
  approvedOntologyWrite: AcpPermissionRequest | null;
  sessions: AcpSessionSummary[];
  sessionsUnreadable: boolean;
  choices: AcpSessionChoices;
  reportedPlan: ReportedPlan | null;
  /**
   * The rule, not this turn's state: a turn without undo asks anyway and says so in its own line. Asking holds
   * only once the agent is in a mode that asks too. `null` where the agent's own settings decide it and nobody
   * here knows them.
   */
  writesWithoutCard: boolean | null;
  chooseModel: (modelId: string) => Promise<void>;
  chooseMode: (modeId: string) => Promise<void>;
  start: () => Promise<void>;
  /** Whether `start` would show a conversation of before, and end no agent that runs beside it. Absent where a start needs the agent. */
  hasKeptTalk?: () => Promise<boolean>;
  send: SendRequest;
  sendInvestigation: (text: string, guard: InvestigationSendGuard, shown?: string) => Promise<boolean>;
  cancel: () => void;
  stopTurn: () => void;
  stop: (asked?: boolean, running?: boolean | null | Promise<boolean | null>) => Promise<void>;
  leftRunning: () => Promise<boolean | null>;
  commandRuns: () => Promise<boolean>;
  commands: readonly string[];
  switchSession: (sessionId: string | null, asked?: boolean) => Promise<void>;
  reopen: (asked?: boolean) => Promise<void>;
  retry: () => Promise<void>;
  restOn: (sessionId: string) => Promise<void> | null;
}

/** A hook that holds one conversation of an agent, whatever runs the agent. */
export type UseSession = (options: UseAcpSessionOptions) => HeldSession;
