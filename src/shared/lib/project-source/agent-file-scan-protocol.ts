// Generated from `src-tauri/crates/agent-file-scan/` by ts-rs; do not edit. Regenerate with
// `AGENT_FILES_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-file-scan bindings`.

export type ScannedFile = { path: string, text: string,
/**
 * The size on disk, which a config file's kept part is smaller than.
 */
bytes: number,
/**
 * What a skill says of itself in its `SKILL.md`'s frontmatter, which a tool reads first.
 */
description?: string, };

export type HookStatus = "wired" | "missing" | "unresolved";

export type HookScriptRef = { path: string | null,
/**
 * As written, so the screen shows what it tried.
 */
command: string, };

export type HookFact = {
/**
 * The events the script runs at, joined by ` · `.
 */
events: string, ref: HookScriptRef, status: HookStatus, };

export type HookConfigFacts = { configPath: string, hooks: Array<HookFact>,
/**
 * The tool runs a hook only after an approval Atlas cannot read (Codex).
 */
approvalGate: boolean, };

export type CheckScript = { name: string,
/**
 * Empty when `package.json` gives the name no command text.
 */
command: string, };

export type DeclarationOrigin = "rule" | "git-hook" | "script" | "workflow";

export type ScopeDeclaration = { id: string, origin: DeclarationOrigin,
/**
 * Quoted from the file; empty for a rule with no `paths:`, which loads every session.
 */
declaration: string, };

export type GitHook = { name: string,
/**
 * Empty when the hook could not be read.
 */
text: string, };

export type NamedText = { path: string, text: string, };

/**
 * Why one path went unread while the rest of the scan still counts.
 */
export type SkipReason = "not-allowed" | "secret" | "too-large" | "not-text" | "changed" | "unreadable" | "link" | "in-the-cloud";

export type SkippedPath = { path: string, reason: SkipReason, };

/**
 * What a scan found, in the order it read it.
 */
export type AgentFileScan = { files: Array<ScannedFile>, hookGroups: Array<HookConfigFacts>, checkScripts: Array<CheckScript>, declarations: Array<ScopeDeclaration>, gitHooks: Array<GitHook>, workflows: Array<NamedText>, checkPrograms: NamedText | null,
/**
 * The repository's own folders: no dot, build, ignored or excluded one.
 */
topLevelFolders: Array<string>,
/**
 * Paths refused one by one; nothing above counts them.
 */
skipped: Array<SkippedPath>, };

export type ScanStage = "roots" | "nested" | "agent-directories" | "hooks";

/**
 * How far a stage is; `total` is there only when it is known before the stage starts.
 */
export type ScanProgress = { stage: ScanStage, done: number, total: number | null, };

/**
 * A record's verdict as its file writes it.
 */
export type Verdict = { "kind": "adopted" } | { "kind": "rejected" } | { "kind": "inconclusive" } | { "kind": "fixed" } | { "kind": "none" } | { "kind": "unknown", value: string, };

/**
 * One entry of a record's `metrics`, as its line writes it. `number` is false for text, a list or
 * a map: the record still shows, and only this row says so.
 */
export type Metric = { name: string, written: string, number: boolean, };

/**
 * A record's own `Follow-up (YYYY-MM-DD): …` line, quoted whole, and the record file it names.
 */
export type FollowUp = { date: string, line: string, target: string | null, };

/**
 * One record in the list: its fields, never its text.
 */
export type ExperimentRecord = {
/**
 * Its file name in `docs/experiments`.
 */
file: string, title: string,
/**
 * `YYYY-MM-DD`: its `date`, or else its file name's prefix.
 */
date: string, verdict: Verdict, subjects: Array<string>, metrics: Array<Metric>, links: Array<string>,
/**
 * The date of its last own Follow-up line; only such a line marks a record.
 */
followedUp: string | null,
/**
 * Other records its links or body name, by file name. Claims no change of result.
 */
cites: Array<string>, citedBy: Array<string>, };

/**
 * Why a declared record was not read.
 */
export type NotReadReason = "unparsed" | "noDate" | "newerFormat" | "tooLarge";

export type RecordNotRead = { file: string, reason: NotReadReason,
/**
 * The `experiment_schema` value of a newer format.
 */
value: string | null, };

/**
 * The list Harness › Experiments draws: records newest first (date, then file name, both
 * descending), the declared files not read, how many candidates past the newest
 * [`RECORDS_READ_MAX`] were not read at all, and how many are only in the cloud. Those last two are
 * counts alone: no text says that one of them is a record.
 */
export type ExperimentRecords = { records: Array<ExperimentRecord>, notRead: Array<RecordNotRead>, moreNotRead: number, inTheCloud: number, };

/**
 * One selected record's whole text, with its Follow-up lines read from it.
 */
export type ExperimentText = { file: string, text: string, bytes: number, followUps: Array<FollowUp>, };
