// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p granted-vault --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** What agents wrote in a vault, from its activity log. */
    vault_activity_log: { kind: 'fetch'; input: VaultRecordAsked; output: ActivityLog; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Whether an agent says it is at work in a vault. */
    vault_agent_heartbeat: { kind: 'fetch'; input: VaultRecordAsked; output: HeartbeatRead; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The writes agents in the app asked for in a vault. */
    vault_agent_work: { kind: 'fetch'; input: VaultRecordAsked; output: AgentWork; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The newest answers agents gave from the map of a vault. */
    vault_analyses: { kind: 'fetch'; input: VaultRecordAsked; output: Analyses; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** A document with a person's own answer in it, or null when it does not ask the question. */
    vault_answered_text: { kind: 'query'; input: VaultAnsweredTextInput; output: string | null; code: never };
    /** The concept sets and Library folders a person saved in a vault. */
    vault_collections: { kind: 'fetch'; input: VaultRecordAsked; output: CollectionsFile; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The MCP servers a person attached to the agents of a vault. */
    vault_connectors: { kind: 'fetch'; input: VaultRecordAsked; output: ConnectorsFile; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The last finished map check of a vault. */
    vault_finished_check: { kind: 'fetch'; input: VaultRecordAsked; output: FinishedCheckRead; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** What the documents of a vault say they do not know, by domain. */
    vault_open_lines: { kind: 'fetch'; input: VaultOpenLinesInput; output: OpenLines; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The Git repositories among the folders the person already opened to Atlas, newest work first. */
    vault_recent_projects: { kind: 'fetch'; input: VaultRecentProjectsInput; output: RecentProjects; code: never };
    /** What taking folders off the folder list takes with it: which maps lose their code. */
    vault_removals_told: { kind: 'fetch'; input: VaultRemovalsToldInput; output: RemovalsTold; code: 'folder-list-not-read' | 'folder-list-unreadable' };
    /** What ran in a vault, from its rounds ledger. */
    vault_rounds_ledger: { kind: 'fetch'; input: VaultRecordAsked; output: RoundsLedger; code: 'starting' | 'vault-missing' | 'vault-record-unreadable' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** What left the computer for a model, from a vault's sent log. */
    vault_sent_log: { kind: 'fetch'; input: VaultSentLogInput; output: SentLog; code: 'sent-log-changed' | 'sent-log-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The newest answers a person gave in the documents of a vault. */
    vault_settled_answers: { kind: 'fetch'; input: VaultSettledAnswersInput; output: Array<SettledAnswer>; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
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

/**
 * The program that runs the agent, `claude-acp`.
 */
export type AgentRuntimeId = string;

export type AgentSessionId = string;

export type AgentState = "planning" | "editing" | "verifying" | "blocked" | "complete";

/**
 * The writes the agents in the app asked for in one vault. The counts are of the whole file.
 */
export type AgentWork = { "kind": "absent" } | { "kind": "read",
/**
 * The last ones, each as its last line has it, the newest at the end.
 */
decisions: Array<WorkDecision>,
/**
 * Lines a newer Atlas wrote.
 */
newer: Count,
/**
 * Lines that do not read.
 */
damaged: Count, };

/**
 * The newest answers of a vault. The counts are of the files read, not of the whole archive.
 */
export type Analyses = { "kind": "absent" } | { "kind": "read",
/**
 * The newest first.
 */
runs: Array<RecordedAnalysis>,
/**
 * Whether the archive holds files older than those read.
 */
hasOlder: boolean,
/**
 * Files a newer Atlas wrote.
 */
newer: Count,
/**
 * Files that do not read, or no longer hold what they were stamped with.
 */
damaged: Count, };

export type AnalysisMode = "meaning" | "architecture";

/**
 * Where it was asked.
 */
export type AnalysisSurface = "map" | "analysis" | "architecture";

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

export type CollectionFolder = { id: CollectionId, name: string, parentId: CollectionId | null, order: Count,
/**
 * What a concept set has more than a folder.
 */
constellation: ConstellationFacts | null, other: OtherFields, };

/**
 * A lowercase UUID.
 */
export type CollectionId = string;

export type CollectionItem = { id: CollectionId, folderId: CollectionId | null, order: Count, label: string, target: CollectionTarget, other: OtherFields, };

export type CollectionTarget = { "kind": "source", path: string, other: OtherFields, } | { "kind": "wiki", path: string, other: OtherFields, } | { "kind": "ontology", uid: string, lastKnownPath: string, other: OtherFields, };

export type CollectionsFile = { "kind": "absent" } | { "kind": "blank",
/**
 * As it stands in the file, for the save to compare.
 */
text: string, } | { "kind": "ready",
/**
 * As it stands in the file, for the save to compare.
 */
text: string, folders: Array<CollectionFolder>, items: Array<CollectionItem>, other: OtherFields, } | { "kind": "newer" } | { "kind": "unsupported" } | { "kind": "damaged" };

export type ConceptId = string;

export type Connector = { id: ConnectorId,
/**
 * What the agent calls it.
 */
name: string, transport: ConnectorTransport,
/**
 * Of a program.
 */
command: string | null, args: Array<string>,
/**
 * Of a web server.
 */
url: string | null, env: Array<ConnectorVariable>, headers: Array<ConnectorVariable>,
/**
 * Off unless the file says it is on.
 */
enabled: boolean,
/**
 * Where it came from. It decides nothing.
 */
origin: string | null, };

/**
 * A server as the page sends it.
 */
export type ConnectorAsked = { id: ConnectorId, name: string, transport: ConnectorTransport, command?: string | null, args: Array<string>, url?: string | null, env: Array<VariableAsked>, headers: Array<VariableAsked>, enabled: boolean, origin?: string | null, };

/**
 * What a person did to one server.
 */
export type ConnectorChange = { "kind": "save" } & ConnectorAsked | { "kind": "remove", id: ConnectorId, } | { "kind": "rename", id: ConnectorId, name: string, } | { "kind": "switch", id: ConnectorId, isOn: boolean, };

/**
 * Stays when the server is renamed, so its keychain places do.
 */
export type ConnectorId = string;

/**
 * A server and what its row in the file is.
 */
export type ConnectorRow = { server: Connector,
/**
 * Which bytes the row was, for a change made on what the screen showed of it.
 */
version: string,
/**
 * Which line runs, for this computer's approval of it: all that decides what starts and what it is
 * given. It covers a value the page is not told no more than the mark in its place does.
 */
line: string,
/**
 * Its arguments or its address show a secret.
 */
isLineSecret: boolean, };

/**
 * The transports an agent session carries.
 */
export type ConnectorTransport = "stdio" | "http";

/**
 * An environment variable or a header.
 */
export type ConnectorVariable = { name: string,
/**
 * The keychain place that holds its value.
 */
secretRef: string | null,
/**
 * As the file holds it. None beside a keychain place, which wins over it, and none under a
 * credential's name.
 */
value: string | null,
/**
 * The file holds a value in plain text under a credential's name, so its server is not started.
 */
hasPlainSecret: boolean,
/**
 * The file holds a secret in plain text and its server still starts: the page may hand `value` on,
 * and neither shows nor keeps it.
 */
isExposed: boolean,
/**
 * No new value may be written in plain text under this name.
 */
isSecretName: boolean, };

export type ConnectorsChangeAsked = { change: ConnectorChange,
/**
 * The version of the file it was made on; none where there was no file.
 */
seen?: string | null,
/**
 * The version of the row a save, a rename or a removal is about, as the screen showed it; none for a server
 * the screen did not have.
 */
shown?: string | null,
/**
 * Asked by a guided setup, which changes only the server it set up itself.
 */
expected?: ExpectedRow | null, };

export type ConnectorsFile = { "kind": "absent" } | { "kind": "ready",
/**
 * The rows that read, in their order.
 */
rows: Array<ConnectorRow>, unread: UnreadRows,
/**
 * Every keychain place a row names, one that does not read too: none of them may be emptied.
 */
places: Array<string>,
/**
 * Which bytes these were, for a change made on them. It says nothing else of them.
 */
version: string, } | { "kind": "newer" } | { "kind": "damaged" };

export type ConstellationFacts = {
/**
 * Why the person collected it.
 */
purpose: string | null, createdAt: Moment, updatedAt: Moment, };

/**
 * How many.
 */
export type Count = number;

/**
 * The lines of one domain's documents.
 */
export type DomainOpenLines = {
/**
 * `null`: the documents name no domain of the vault.
 */
domain: OpenLinesDomain | null, lines: Array<OpenLine>, };

/**
 * What a setup last saw of its server.
 */
export type ExpectedRow = {
/**
 * None when the file did not have it yet.
 */
server?: ConnectorAsked | null, };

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
lastTool: string | null,
/**
 * Atlas wrote it for a turn of its own, which ends with the app.
 */
byAtlas: boolean, updatedAt: Moment,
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
 * Those whose code changed, which Review counts; none when `tooMany` or not written.
 */
changedConcepts: Count | null,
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
 * One paragraph or open question of a document's uncertainty section.
 */
export type OpenLine = {
/**
 * The document it stands in, by its path without `.md`.
 */
slug: string,
/**
 * What the map calls that document.
 */
concept: string,
/**
 * The line of the file it starts on.
 */
line: Count,
/**
 * The document's own words, on one line.
 */
statement: string,
/**
 * The heading it stands under, as written.
 */
section: string, };

/**
 * What the documents say they do not know: the domain with the most lines first, those without a
 * domain last.
 */
export type OpenLines = { domains: Array<DomainOpenLines>, documentsRead: Count,
/**
 * Damaged or refused, and left out.
 */
documentsUnreadable: Count, };

/**
 * A domain document.
 */
export type OpenLinesDomain = { slug: string, name: string, };

/**
 * What another build wrote in a record beside the fields this one knows. The page gives it back as it
 * is when it saves the record, and reads nothing in it.
 */
export type OtherFields = { [field: string]: unknown };

/**
 * A page a pass left as it must not, and what Atlas did with it.
 */
export type PageUndone = { path: string, reason: UndoReason, key: string | null, action: UndoAction,
/**
 * Where the text taken out was kept.
 */
copy: string | null, };

export type PassKind = "consistency" | "service" | "ontology" | "recheck";

export type PassNote = "no-agent" | "stopped" | "cut-short";

export type PassOutcome = "rechecked" | "held" | "reviewed" | "stale" | "redrafted" | "refused" | "failed" | "asleep";

/**
 * What started a run; one this build does not know is the clock's.
 */
export type PassTrigger = "clock" | "manual" | "catch-up" | "saved";

export type RecentProjects = {
/**
 * Their folders, the one worked on last first.
 */
folders: Array<string>, };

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
basis: string | null,
/**
 * The connected code folder its files are in; none for the repository around the vault.
 */
source: string | null,
/**
 * The commit there whose files the agent's changes were read from.
 */
comparedFrom: string | null,
/**
 * The corrections the agent proposed.
 */
edits: Array<RecheckEdit> | null, };

/**
 * How Atlas settled one concept of a recheck run.
 */
export type RecheckConceptOutcome = "accurate" | "outdated" | "left";

/**
 * A passage of a document and what an agent would write in its place.
 */
export type RecheckEdit = { passage: string, replacement: string, check: RecheckEditCheck,
/**
 * What the second agent found, when `check` is `doubted`.
 */
doubt: string | null, };

/**
 * What a second agent, reading the code, said of a proposed correction.
 */
export type RecheckEditCheck = "holds" | "doubted" | "unchecked";

export type RecheckError = "reply-unreadable" | "head-moved" | "commit-held" | "commit-refused" | "commit-rewritten" | "interrupted";

export type RecheckHold = { reason: RecheckHoldReason, detail: string, };

export type RecheckHoldReason = "git" | "branch" | "aside" | "refused";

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
 * One question and its answer.
 */
export type RecordedAnalysis = { id: RecordedAnalysisId, createdAt: Moment, mode: AnalysisMode, scope: RecordedScope, request: RecordedRequest, origin: RecordedOrigin, basis: RecordedBasis,
/**
 * In Markdown.
 */
answer: string, };

export type RecordedAnalysisId = string;

export type RecordedBasis = { sourceFingerprint: string | null, };

export type RecordedOrigin = { surface: AnalysisSurface, runtimeId: AgentRuntimeId, sessionId: AgentSessionId | null, userEventId: TurnEventId, outcome: TurnOutcome, };

/**
 * What was asked, whole.
 */
export type RecordedRequest = { id: TurnEventId, text: string, };

export type RecordedScope = { projectSlug: string | null, projectUid: string | null, targetSlugs: Array<string>, };

/**
 * What each press asked about would take.
 */
export type RemovalsTold = {
/**
 * In the order they were asked.
 */
removals: Array<Taken>,
/**
 * Recorded permissions and choices that would be left with every row gone. Absent when this build cannot tell:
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
 * One dated answer a concept document holds, with what the map calls the document.
 */
export type SettledAnswer = {
/**
 * The document it stands in, by its path without `.md`.
 */
slug: string,
/**
 * The line of the file it starts on.
 */
line: Count,
/**
 * The answer on one line, without its dated mark.
 */
text: string,
/**
 * `(a person's answer, YYYY-MM-DD)`, spelled as the request spells it.
 */
stamp: string,
/**
 * `YYYY-MM-DD`.
 */
date: string, name: string | null, domain: string | null, };

/**
 * What one press would take besides the folders it names.
 */
export type Taken = {
/**
 * The rows that stay and whose map can no longer read its code, each as it was asked.
 */
maps: Array<string>,
/**
 * The rows that stay and whose chats end, though a launch lets Atlas read the code of their map: it
 * lies in the app's own folder, in a folder taken off.
 */
pausedMaps: Array<string>,
/**
 * The code folders Atlas can no longer read after a restart.
 */
codeFolders: Array<string>,
/**
 * Whether a map that stays, whose connections cannot be read now, may lose code that lay in a
 * folder taken off.
 */
unchecked: boolean, };

/**
 * A message of the conversation the answer came from.
 */
export type TurnEventId = string;

export type TurnOutcome = "completed" | "cancelled" | "failed";

export type UndoAction = "restored" | "removed" | "failed" | "left";

export type UndoReason = "not-draft" | "duplicate-key" | "forbidden-key" | "no-frontmatter" | "unreadable";

/**
 * The rows without an id, a name or a transport an agent session carries. They stay in the file.
 */
export type UnreadRows = { count: number,
/**
 * One of them holds a secret in plain text.
 */
hasSecret: boolean, };

/**
 * An environment variable or a header as the page sends it. It never holds the plain text the file
 * has under a credential's name, since the page is not told it.
 */
export type VariableAsked = { name: string, secretRef?: string | null, value?: string | null, };

export type VaultAnsweredTextInput = {
/**
 * The document as the screen holds it.
 */
text: string,
/**
 * The open question answered; `null` answers the document as a whole.
 */
question?: string | null, answer: string,
/**
 * `YYYY-MM-DD`, the day on the person's own calendar.
 */
date: string, };

export type VaultOpenLinesInput = { vaultPath: AskedVault,
/**
 * `en`, `ko`, ...: the language documents are named in.
 */
locale: string, };

export type VaultRecentProjectsInput = Record<symbol, never>;

export type VaultRecordAsked = { vaultPath: AskedVault, };

export type VaultRemovalsToldInput = {
/**
 * Every folder on the list, the open one too.
 */
listed: AskedFolders,
/**
 * The folders each press would take off.
 */
removals: AskedRemovals, };

export type VaultSentLogInput = { vaultPath: AskedVault, };

export type VaultSettledAnswersInput = { vaultPath: AskedVault,
/**
 * `en`, `ko`, ...: the language documents are named in.
 */
locale: string, };

export type Verdict = "allowed" | "rejected";

/**
 * One write an agent asked for, and what was decided.
 */
export type WorkDecision = { id: WorkDecisionId, updatedAt: Moment,
/**
 * The program that runs the agent, `claude-acp`.
 */
agent: string,
/**
 * What the person had asked, cut short.
 */
request: string, tool: string, decision: Verdict, result: WorkResult,
/**
 * Concepts and relations it would write.
 */
items: Count,
/**
 * Written without a card, so no person pressed.
 */
appliedWithoutReview: boolean, };

export type WorkDecisionId = string;

export type WorkResult = "pending" | "completed" | "failed" | "cancelled" | "not-run";
