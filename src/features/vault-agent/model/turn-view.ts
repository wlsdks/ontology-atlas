import type {
  CitedParagraph,
  Grounding,
  NoticeCode as RunnerNoticeCode,
  ToolOutcome,
  TurnErrorCode,
} from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * What the screens draw of a turn the app runs. `ProposedFileChange.before/after` is shared by the
 * diff card and the applier, or what the person saw is not what gets written.
 */

export interface ToolCallRecord {
  id: string;
  name: string;
  args: unknown;
  /** The target shown in the screen's row (a node slug and the like). Empty string when absent. */
  target: string;
  /** The measured character count actually sent in this round trip. No estimates. */
  sentChars: number;
  outcome: ToolOutcome;
  summary: string;
}

export interface ProposedFileChange {
  path: string;
  kind: 'create' | 'modify';
  /** modify: the full file at proposal time. Null for create. */
  before: string | null;
  after: string;
}

export interface ProposalChange {
  id: string;
  summary: string;
  files: ProposedFileChange[];
  /** Required for the patch family — the mtime at proposal time. If it differs on apply, nothing is written. */
  expectedMtime?: number;
}

/** The pages one Compile turn would write, each file once. */
export interface AgentProposal {
  id: string;
  changes: ProposalChange[];
}

/** One write that waits for the person, with the exact text the card shows. */
export interface WaitingToolCall {
  /** The id the app holds the write under; Apply names it. */
  id: string;
  name: string;
  /** What Apply sends: for a previewed tool, `confirm: true`. */
  args: Record<string, unknown>;
  /** The server's preview reply, or the arguments as sent. */
  shown: string;
  shownKind: 'preview' | 'arguments';
  /** The vault files it touches; null when its arguments do not name them all. */
  files: readonly string[] | null;
}

/**
 * The writes of one turn that wait for the person, each with the exact text the card shows.
 * Apply sends those same calls to the server in order; Cancel sends none.
 */
export interface AgentToolApproval {
  id: string;
  status: 'pending' | 'applying' | 'applied' | 'failed' | 'cancelled';
  calls: WaitingToolCall[];
  /** Why it waits: the person asked to be asked, or this conversation has no undo. */
  reason: 'ask-every-write' | 'undo-not-ready' | 'policy';
  /**
   * After Apply: the calls that were not applied. `tool` is the server's own error reply, written
   * for the agent; `app` is the app's coded rejection, which the card reads as a failure.
   */
  failures?: { id: string; text: string; from: 'tool' | 'app' }[];
  /** Why it was cancelled, when the person did not press Cancel on it. */
  wentBecause?: 'answerer' | 'permission' | 'stopped';
}

export interface ScreenContextSnapshot {
  focusedSlug: string | null;
  focusedTitle: string | null;
  focusedKind: string | null;
  lenses: string[];
  projectTitle: string | null;
  visibleNodeCount: number;
  /**
   * Recently applied changes (git commit subjects, newest first), so work continues without a
   * conversation store. Empty outside git, and then the block is not sent.
   */
  recentChanges?: readonly string[];
}

/** `aborted` and `no-key` are the panel's own; the rest are the runner's. */
type NoticeCode = RunnerNoticeCode | TurnErrorCode | 'aborted' | 'no-key';

export type AgentEvent =
  | { kind: 'user'; text: string; screenContext: ScreenContextSnapshot }
  | {
      kind: 'toolLine';
      call: ToolCallRecord;
      /** Drawn when the call starts; cleared when its result lands. */
      running?: true;
    }
  | {
      kind: 'assistant';
      paragraphs: CitedParagraph[];
      grounding: Grounding;
      sources?: string[];
      /** The next single step from the response's last line; a chip is a prefill, not a send. */
      nextStep?: string | null;
    }
  | { kind: 'notice'; code: NoticeCode; text: string };

type AgentTurnStatus =
  | 'sending'
  | 'running'
  | 'done'
  | 'aborted'
  | 'failed';

export interface AgentTurn {
  id: string;
  events: AgentEvent[];
  roundsUsed: number;
  sentChars: number;
  auditCount: number;
  status: AgentTurnStatus;
  /** Build from code: the runner allows it `CONSTRUCTION_ROUND_CAP` requests. */
  construction?: true;
}

/** Requests a Build from code turn may send, the closing one included; the runner's `CONSTRUCTION_ROUND_CAP` in `rounds.rs`. */
export const CONSTRUCTION_ROUND_CAP = 24;

let turnSeq = 0;

/** The turn created on the frame [send] was pressed, before any network. */
export function startTurn(input: { text: string; screenContext: ScreenContextSnapshot }): AgentTurn {
  turnSeq += 1;
  return {
    id: `turn-${turnSeq}`,
    events: [{ kind: 'user', text: input.text, screenContext: input.screenContext }],
    roundsUsed: 0,
    sentChars: 0,
    auditCount: 0,
    status: 'sending',
  };
}
