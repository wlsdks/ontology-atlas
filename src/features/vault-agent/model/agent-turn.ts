/**
 * The vault agent's data shapes. `ProposedFileChange.before/after` is shared by the diff card
 * and the applier, or what the person saw is not what gets written.
 */

/** What this answer rests on; `citation.ts` decides it and documents each variant. */
export type AnswerGrounding =
  /** At least one `[[slug]]` citation — the sentence points at its own evidence. */
  | 'grounded'
  /** Something was read this turn but no citation was written. The screen compensates with the read list. */
  | 'uncited'
  /** Nothing was read this turn. The answer was given with no evidence. */
  | 'unread';

export interface ToolCallRecord {
  /** The id the vendor gave. Gemini gives none, so the runner synthesizes one. */
  id: string;
  /** Only names identical to MCP's. A name outside the list executes zero times and returns an error. */
  name: string;
  args: unknown;
  /** The target shown in the screen's row (a node slug and the like). Empty string when absent. */
  target: string;
  /** The measured character count actually sent in this round trip. No estimates. */
  sentChars: number;
  outcome: 'ok' | 'error' | 'blocked-write' | 'unknown-tool' | 'args-invalid';
  summary: string;
}

  /** A paragraph with citations. `citations` keeps only slugs actually read this turn. */
export interface CitedParagraph {
  text: string;
  citations: string[];
}

export interface ProposedFileChange {
  path: string;
  kind: 'create' | 'modify';
  /** modify: the full file at proposal time. Null for create. */
  before: string | null;
  after: string;
}

export type ProposalToolName =
  | 'add_concept'
  | 'add_concepts'
  | 'add_relation'
  | 'add_relations'
  | 'patch_concept'
  /** A Compile turn's wiki page; not in `AGENT_TOOLS` (see `compile-tool-catalog.ts`), but it rides `ProposalChange`. */
  | 'propose_wiki_page';

export interface ProposalChange {
  id: string;
  tool: ProposalToolName;
  summary: string;
  files: ProposedFileChange[];
  selected: boolean;
  /** Required for the patch family — the mtime at proposal time. If it differs on apply, nothing is written. */
  expectedMtime?: number;
}

type ProposalStatus =
  | 'pending'
  /** The write is in flight; the reentrancy guard and the button lock both read it, or a double press writes twice. */
  | 'applying'
  | 'applied'
  /** The write itself failed; distinct from 'pending' because files may already have changed. */
  | 'failed'
  | 'cancelled'
  | 'conflict'
  | 'copy-degraded';

export interface AgentProposal {
  id: string;
  status: ProposalStatus;
  changes: ProposalChange[];
  /** Defaults to true when the vault is a git repository. */
  snapshotRequested: boolean;
  applyErrorMessage?: string;
  writtenPaths?: string[];
  refreshErrorMessage?: string;
  /** It applied as soon as it was built, with no card; nobody is named as having approved it. */
  appliedWithoutReview?: true;
  /** Nodes read this turn; a proposal editing another file gets a warning row, narrowing injection-laundered consent. */
  readNodesThisTurn: string[];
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
  /** After Apply: the calls whose reply was an error, with that reply. */
  failures?: { id: string; text: string }[];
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

type NoticeCode =
  | 'network-failed'
  | 'timed-out'
  | 'rate-limited'
  | 'rejected'
  | 'round-cap'
  /** A turn that stopped without calling a tool; symmetric with `round-cap`. */
  | 'no-tool-call'
  | 'aborted'
  | 'audit-blocked'
  | 'cloud-model'
  | 'cloud-model-unconfirmed'
  | 'provider-refused'
  | 'no-key'
  | 'failed';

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
      grounding: AnswerGrounding;
      sources?: string[];
      /** The next single step from the response's last line; a chip is a prefill, not a send. */
      nextStep?: string | null;
    }
  | { kind: 'proposal'; proposal: AgentProposal }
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
  /** Build from code: the runner allows it `CONSTRUCTION_ROUND_CAP` rounds. */
  construction?: true;
}

/** The round cap and the folder-character cap of a turn, as the app's runner holds them. */
export { AGENT_ROUND_CAP, AGENT_TURN_VAULT_CHAR_CAP } from '@/shared/lib/llm-connection/agent-turn-protocol';

/** Rounds a Build from code turn may take; the runner's `CONSTRUCTION_ROUND_CAP` in `rounds.rs`. */
export const CONSTRUCTION_ROUND_CAP = 24;

/**
 * Tool calls one round may make; the rest are answered without running. With the round cap this
 * bounds one turn's replies below what the app's bridge remembers for its audit (512).
 */
export const AGENT_TOOL_CALLS_PER_ROUND = 16;
