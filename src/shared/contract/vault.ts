// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface VaultOperations {
  /** What agents wrote in a vault, from its activity log. */
  vault_activity_log: { kind: 'fetch'; input: VaultActivityLogInput; output: ActivityLog; code: 'activity-log-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  /** Whether an agent says it is at work in a vault. */
  vault_agent_heartbeat: { kind: 'fetch'; input: VaultAgentHeartbeatInput; output: HeartbeatRead; code: 'heartbeat-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  /** The last finished map check of a vault. */
  vault_finished_check: { kind: 'fetch'; input: VaultFinishedCheckInput; output: FinishedCheckRead; code: 'finished-check-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  /** What taking folders off the folder list takes with it: which maps lose their code. */
  vault_removals_told: { kind: 'fetch'; input: VaultRemovalsToldInput; output: RemovalsTold; code: 'folder-list-not-read' | 'folder-list-unreadable' };
  /** What ran in a vault, from its rounds ledger. */
  vault_rounds_ledger: { kind: 'fetch'; input: VaultRoundsLedgerInput; output: RoundsLedger; code: 'rounds-ledger-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  /** What left the computer for a model, from a vault's sent log. */
  vault_sent_log: { kind: 'fetch'; input: VaultSentLogInput; output: SentLog; code: 'sent-log-changed' | 'sent-log-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
}

/**
 * One write an agent made.
 */
export type ActivityEntry = { at: Moment, tool: string,
/**
 * A concept's slug, a path or `(batch)`.
 */
target: string, summary: string, agent: string | null, why: string | null, };

/**
 * The activity log of one vault. The counts are of the whole file, not of the entries alone.
 */
export type ActivityLog = { "kind": "absent" } | { "kind": "read",
/**
 * The last ones, the newest at the end.
 */
entries: Array<ActivityEntry>,
/**
 * Lines a newer Atlas wrote.
 */
newer: Count,
/**
 * Lines that do not read.
 */
damaged: Count, };

export type AgentState = "planning" | "editing" | "verifying" | "blocked" | "complete";

/**
 * Folders of the app's list, each by the path its row holds. They are looked up in the grants, and
 * nothing of one is read but the code folders a granted one names.
 */
export type AskedFolders = Array<string>;

/**
 * Folders asked about together, once for each press that would take them off.
 */
export type AskedRemovals = Array<AskedFolders>;

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

export type ChangedSource = { path: string,
/**
 * Slugs.
 */
pages: Array<string>, };

export type ConceptId = string;

/**
 * How many.
 */
export type Count = number;

export type FindingRule = "code-changed" | "cited-file-gone" | "names-gone-file" | "description-behind";

export type FinishedCheck = {
/**
 * The run's id, the one its ledger line carries.
 */
id: RunId, endedAt: Moment, branch: string | null,
/**
 * The branch the check before this one ran on, when it was another one.
 */
otherBranch: string | null,
/**
 * `compared + notDated`.
 */
concepts: Count, compared: Count, notDated: Count,
/**
 * Slugs of concepts that were not compared; fewer than `notDated` when they are not all named.
 */
leftOut: Array<string>,
/**
 * Some folders were not read, so their concepts are in none of the counts.
 */
partlyListed: boolean, hasCode: boolean, totalFindings: Count,
/**
 * More was found than is kept, so nothing is marked new.
 */
tooMany: boolean,
/**
 * No check had finished before this one, so nothing is marked new. A file from before the field
 * says no.
 */
isFirst: boolean,
/**
 * False when which findings are new cannot be told, so nothing is marked new.
 */
newKnown: boolean, findings: Array<KeptFinding>, };

/**
 * The last finished map check of one vault.
 */
export type FinishedCheckRead = { "kind": "absent" } | { "kind": "finished", check: FinishedCheck, } | { "kind": "newer" } | { "kind": "damaged" };

export type Heartbeat = {
/**
 * The runtime's name, as the agent gave it.
 */
agent: string, state: AgentState, summary: string | null,
/**
 * The slug of the concept it works on.
 */
concept: string | null, files: Array<string>,
/**
 * The first step of its plan.
 */
nextStep: string | null,
/**
 * The last of the map's tools it called.
 */
lastTool: string | null, updatedAt: Moment,
/**
 * From then on it says nothing of now.
 */
staleAt: Moment, };

/**
 * What the vault says of an agent at work in it.
 */
export type HeartbeatRead = { "kind": "absent" } | { "kind": "written", heartbeat: Heartbeat, } | { "kind": "newer" } | { "kind": "damaged" };

export type KeptFinding = {
/**
 * The concept's slug.
 */
conceptId: ConceptId, rule: FindingRule,
/**
 * The file the finding is about; empty for `description-behind`.
 */
path: string,
/**
 * When the file changed; none when Git did not say.
 */
changedAt: Moment | null,
/**
 * Only for `description-behind`.
 */
daysBehind: number | null, isNew: boolean, };

export type MapCheckCounts = { concepts: Count, compared: Count, notDated: Count, partlyListed: boolean, hasCode: boolean, totalFindings: Count, newFindings: Count,
/**
 * Distinct concepts with a finding; none when `tooMany`.
 */
foundConcepts: Count | null,
/**
 * Distinct concepts with a new one.
 */
newConcepts: Count, tooMany: boolean,
/**
 * No check had finished before this one.
 */
isFirst: boolean, newKnown: boolean, };

/**
 * Only `checked` counts: any other end left the last finished check as it was.
 */
export type MapCheckEnd = "checked" | "nothing-compared" | "no-git" | "stopped" | "over-time" | "failed-folder" | "failed-git" | "failed-record";

/**
 * One run of the map check.
 */
export type MapCheckRun = { id: RunId, roundId: ScheduleId, roundName: string, trigger: PassTrigger, startedAt: Moment, endedAt: Moment, end: MapCheckEnd,
/**
 * Present exactly when `end` is `checked`.
 */
counts: MapCheckCounts | null, branch: string | null,
/**
 * The branch the check before this one ran on, when it was another one.
 */
otherBranch: string | null,
/**
 * Git's own words for a failure, cut, or the code of a record that was not saved.
 */
detail: string | null, wallMs: Millis, cpuMs: Millis, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * A page a pass left as it must not, and what Atlas did with it.
 */
export type PageUndone = { path: string, reason: UndoReason, key: string | null, action: UndoAction,
/**
 * Where the text taken out was kept.
 */
copy: string | null, };

export type PassKind = "consistency" | "service" | "ontology" | "recheck";

export type PassNote = "no-agent" | "stopped";

export type PassOutcome = "rechecked" | "held" | "reviewed" | "stale" | "redrafted" | "refused" | "failed" | "asleep";

/**
 * What started a run; one this build does not know is the clock's.
 */
export type PassTrigger = "clock" | "manual" | "catch-up" | "saved";

export type RecheckConcept = { slug: string,
/**
 * Vault-relative document.
 */
path: string, outcome: RecheckConceptOutcome,
/**
 * Cited files whose change was sent to the agent.
 */
files: Array<string>,
/**
 * The agent's reason, cut.
 */
reason: string | null,
/**
 * The passage the agent named as out of date, cut.
 */
passage: string | null, leftReason: RecheckLeftReason | null,
/**
 * The cited path that was refused or not read, for the two reasons that name one.
 */
leftPath: string | null,
/**
 * The document's dating commit and its files' commits, so an unchanged concept left undecided
 * is not sent again.
 */
basis: string | null, };

/**
 * How Atlas settled one concept of a recheck run.
 */
export type RecheckConceptOutcome = "accurate" | "outdated" | "left";

export type RecheckError = "reply-unreadable" | "head-moved" | "commit-held" | "commit-refused" | "commit-rewritten" | "interrupted";

export type RecheckHold = { reason: RecheckHoldReason, detail: string, };

export type RecheckHoldReason = "git" | "branch" | "refused";

/**
 * Why a concept was left "Not decided", when the agent's own reason is not the reason.
 */
export type RecheckLeftReason = "no-answer" | "changed-meanwhile" | "refused-path" | "cut-unread" | "cannot-tell" | "too-large" | "mark-failed";

export type RecheckRecord = {
/**
 * HEAD when the run started.
 */
head: string | null,
/**
 * The run's own commit, when it committed.
 */
commit: string | null, concepts: Array<RecheckConcept>, sentBytes: ByteSize, waiting: Count, skippedUncommitted: Count, ignored: Count, hold: RecheckHold | null, error: RecheckError | null,
/**
 * Git's words for a refusal.
 */
detail: string | null,
/**
 * After a refused commit or an interrupted run: documents put back, and where the taken-out
 * text was kept.
 */
restored: Count | null, copy: string | null,
/**
 * On the line that undid part or all of the run with this id.
 */
undoOf: RunId | null,
/**
 * On an undo line: the documents it put back.
 */
undone: Array<string> | null,
/**
 * After `commit-rewritten`: documents whose commit holds what someone saved meanwhile.
 */
rewritten: Array<string> | null,
/**
 * After `commit-rewritten`: documents whose text on disk is not the committed one. An older line
 * names them in `rewritten`.
 */
diskDiffers: Array<string> | null, };

/**
 * What each press asked about would take.
 */
export type RemovalsTold = {
/**
 * In the order they were asked.
 */
removals: Array<Taken>,
/**
 * Recorded permissions that would be left with every row gone. Absent when this build cannot tell:
 * a newer Atlas wrote one of the records.
 */
unlisted: Count | null,
/**
 * Whether undo history that clearing everything was to delete is still there.
 */
undoLeft: boolean, };

/**
 * One pass of a schedule, or a gap.
 */
export type RoundPass = { id: RunId,
/**
 * None for an `asleep` gap, which belongs to no schedule.
 */
roundId: ScheduleId | null, roundName: string | null, kind: PassKind | null, startedAt: Moment, endedAt: Moment, outcome: PassOutcome, checked: Count,
/**
 * Pages whose source changed under them.
 */
stale: Array<string>,
/**
 * The changed sources and the pages of `stale` resting on each; none on a line that did not
 * record them.
 */
changedSources: Array<ChangedSource> | null,
/**
 * Paths written by the pass.
 */
written: Array<string>,
/**
 * Tool names or paths the standing scope refused.
 */
refused: Array<string>,
/**
 * Tools the pass called.
 */
called: Array<string>,
/**
 * Place labels; none on a line that did not record them.
 */
places: Array<string> | null, agentTurns: number,
/**
 * In the locale the pass ran under.
 */
summary: string, trigger: PassTrigger, note: PassNote | null, undone: Array<PageUndone> | null, leftAsIs: Array<string> | null,
/**
 * A recheck run, or the undo of one (`undoOf`).
 */
recheck: RecheckRecord | null, };

/**
 * The run history of one vault. The counts are of the whole file.
 */
export type RoundsLedger = { "kind": "absent" } | { "kind": "read",
/**
 * The passes and gaps among the last lines, the newest at the end.
 */
passes: Array<RoundPass>,
/**
 * The map checks among the last lines, the newest at the end.
 */
mapChecks: Array<MapCheckRun>,
/**
 * Lines a newer Atlas wrote.
 */
newer: Count,
/**
 * Lines that do not read.
 */
damaged: Count, };

export type RunId = string;

export type ScheduleId = string;

export type SentEnded = "ok" | "denied" | "error" | "not-sent" | "open" | "unknown";

/**
 * The requests of one vault's log; by default, those of a vault that sent nothing. The counts are of
 * the whole file, not of the rows alone.
 */
export type SentLog = {
/**
 * The last ones, the newest at the end.
 */
rows: Array<SentRow>,
/**
 * Every request that left, also one of which only the end is in the file; a run of many counts
 * once.
 */
total: Count,
/**
 * Lines a newer Atlas wrote. They are in no other number here.
 */
newer: Count,
/**
 * Lines that do not read. They are in no other number here.
 */
damaged: Count, };

export type SentPurpose = "verify" | "ask" | "judgment" | "embed-build" | "embed-query" | "model-download" | "unknown";

/**
 * One request, or one run of them. A request whose own line is gone is told by its end.
 */
export type SentRow = {
/**
 * When it was sent, or ended when only its end is in the file.
 */
sentAt: Moment,
/**
 * The host, or the provider's name on a line from before hosts were written.
 */
to: string, purpose: SentPurpose, what: SentWhat, ended: SentEnded, };

/**
 * What left.
 */
export type SentWhat = { "kind": "vault", chars: Count, } | { "kind": "passages", passages: Count, chars: Count, } | { "kind": "question", chars: Count, } | { "kind": "pasted", chars: Count, } | { "kind": "download", model: string, } | { "kind": "unknown" };

/**
 * What one press would take besides the folders it names.
 */
export type Taken = {
/**
 * The rows that stay and whose map can no longer read its code, each as it was asked.
 */
maps: Array<string>,
/**
 * The code folders Atlas can no longer read after a restart.
 */
codeFolders: Array<string>,
/**
 * Whether a map that stays, whose connections cannot be read now, may lose code that lay in a
 * folder taken off.
 */
unchecked: boolean, };

export type UndoAction = "restored" | "removed" | "failed" | "left";

export type UndoReason = "not-draft" | "duplicate-key" | "forbidden-key" | "no-frontmatter" | "unreadable";

export type VaultActivityLogInput = { vaultPath: AskedVault, };

export type VaultAgentHeartbeatInput = { vaultPath: AskedVault, };

export type VaultFinishedCheckInput = { vaultPath: AskedVault, };

export type VaultRemovalsToldInput = {
/**
 * Every folder on the list, the open one too.
 */
listed: AskedFolders,
/**
 * The folders each press would take off.
 */
removals: AskedRemovals, };

export type VaultRoundsLedgerInput = { vaultPath: AskedVault, };

export type VaultSentLogInput = { vaultPath: AskedVault, };
