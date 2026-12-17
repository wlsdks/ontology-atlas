/**
 * The meaning-transition record as `src-tauri/src/meaning_transition_archive/record/rules.rs`
 * prepares, verifies and reads it (`atlas-meaning-transition/v2`). Written by hand: the record
 * crosses as JSON text in its own key order, which a generated type cannot describe.
 */
type Sha256 = `sha256:${string}`;
type RequestId = string | number;

interface TransitionV2ArtifactRef { ref: string; contentDigest: Sha256 }
interface TransitionV2Identity { vaultId: string; sessionGeneration: number; userEventId: string; requestId: RequestId; toolCallId: string }
interface TransitionV2ProposalBinding {
  identity: TransitionV2Identity;
  request: { outcome: string; nonGoals: string[] | null };
  sourceRevision: string | null;
  meaningRevision: string | null;
  contentDigest: string | null;
  rawInput: Record<string, unknown>;
  digest: string;
}
type TransitionV2ReviewEvidence =
  | { status: 'unavailable'; reason: string }
  | {
      status: 'observed';
      proposalBinding: TransitionV2ProposalBinding;
      source: {
        status: 'observed'; rootPath: string; sourceId: string; kind: 'git' | 'folder'; revision: string;
        fingerprint: string; dirty: boolean | null; sourceBasisId: string;
      };
    };
type TransitionV2GitObservation =
  | { status: 'observed'; repositoryId: string; revision: string; dirty: boolean }
  | { status: 'unavailable'; reason: string };
type TransitionV2Correlation =
  | { status: 'observed'; sessionId: string; requestId: RequestId; toolCallId: string; evidence: 'structured_mcp_approval'; executionPermission: 'pending' | 'allowed' | 'rejected' }
  | { status: 'unavailable'; reason: string; executionPermission: 'unknown' };
interface TransitionV2Row {
  rowId: string; operation: string; target: string; rawGuardDigest: Sha256; expectedPersistedDigest: Sha256;
}
interface TransitionV2RowEvidence {
  rowId: string; execution: 'completed' | 'failed' | 'not_run' | 'unknown';
  readback: 'matched' | 'mismatched' | 'missing' | 'unknown'; persistedDigest: Sha256 | null; error: string | null;
}
export interface MeaningTransitionV2 {
  schema: 'atlas-meaning-transition/v2';
  eventId: string;
  createdAt: string;
  decisionId: string;
  phase: 'decision' | 'terminal';
  previous: null | { eventId: string; createdAt: string; recordDigest: Sha256 };
  identity: TransitionV2Identity;
  task: { label: string; digest: Sha256 };
  proposal: {
    digest: Sha256; rowManifestDigest: Sha256; operation: string; rows: TransitionV2Row[];
    artifacts: { retainedBefore: TransitionV2ArtifactRef; preview: TransitionV2ArtifactRef; decision: TransitionV2ArtifactRef };
  };
  meaningDecision: {
    decisionId: string; action: 'accept_meaning' | 'reject_meaning' | 'defer_meaning'; actionAt: string;
    actor: 'user_action'; authentication: 'unverified'; rationale: string | null; acceptedGaps: string[];
  };
  reviewEvidence: TransitionV2ReviewEvidence;
  acpCorrelation: TransitionV2Correlation;
  git: { source: TransitionV2GitObservation; vault: TransitionV2GitObservation };
  rowEvidence: TransitionV2RowEvidence[];
  receipts: { codeChecks: 'unknown'; merge: 'unknown'; deployment: 'unknown' };
  remainingQuestions: string[];
  outcome: 'accepted_unverified' | 'accepted_partial' | 'accepted_complete' | 'rejected' | 'deferred' | 'unknown';
  recordDigest: Sha256;
}

type ProposalArtifacts = MeaningTransitionV2['proposal']['artifacts'];

/** A record before Rust seals it; without a `decision` artifact, Rust seals the decision's own. */
export type MeaningTransitionV2Input = Omit<MeaningTransitionV2, 'schema' | 'outcome' | 'recordDigest' | 'proposal'> & {
  proposal: Omit<MeaningTransitionV2['proposal'], 'rowManifestDigest' | 'artifacts'> & {
    artifacts: Omit<ProposalArtifacts, 'decision'> & { decision?: ProposalArtifacts['decision'] };
  };
};

/** `meaning_transition_prepare`'s answer. */
export type PreparedMeaningTransition =
  | { status: 'not_created'; reason: 'meaning_decision_unavailable' }
  | { status: 'snapshot'; record: MeaningTransitionV2; decisionArtifact: string };

/** `meaning_transition_verify`'s answer: a record whose digests hold, with its Markdown. */
export type VerifiedMeaningTransition =
  | { status: 'verified'; markdown: string; decisionArtifact: string }
  | { status: 'unverified' };
