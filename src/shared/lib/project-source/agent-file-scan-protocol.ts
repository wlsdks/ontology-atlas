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
export type SkipReason = "not-allowed" | "secret" | "too-large" | "not-text" | "changed" | "unreadable";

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
