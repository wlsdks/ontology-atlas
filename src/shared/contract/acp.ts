// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Whether a hosted agent would write unasked by an allow that a file keeps. */
    agent_kept_allow: { kind: 'fetch'; input: AgentKeptAllowInput; output: KeptAllow; code: never };
    /** Whether what a hosted agent asks before a tool call goes without a card. */
    agent_request_verdict: { kind: 'fetch'; input: AgentRequestVerdictInput; output: HostedVerdict; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Tells the app whether every write of an agent asks. */
    agents_asking: { kind: 'cue'; input: AgentsAskingInput; output: null; code: never };
  }
}

export type AgentKeptAllowInput = { sessionId: string, };

/**
 * Where the files of a request lie is read here, from where its agent was started, and is no part of the
 * question. The caller applies nothing on this answer alone: it reads the setting and the undo of its
 * turn once it has it.
 */
export type AgentRequestVerdictInput = {
/**
 * The vault of the conversation, as it was opened.
 */
vaultPath: AskedVault, request: JudgedRequest,
/**
 * The organization document Atlas's judge found fitting, below the vault.
 */
organizationFits?: string | null, removals: TurnRemovals, };

export type AgentsAskingInput = {
/**
 * The person's setting "Ask before every write".
 */
everyWrite: boolean, };

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

export type HostedVerdict = { "kind": "asks" } | { "kind": "reads", place: ReadIn, } | { "kind": "edits-fix", target: string, } | { "kind": "asks-over-budget", target: string, removes: string, } | { "kind": "applies",
/**
 * What the conversation says was applied.
 */
target: string,
/**
 * The concept a confirmed removal deletes, which counts against the turn.
 */
removes: string | null, };

export type JudgedRequest = { "kind": "in-talk", terminal: string, ask: string, } | { "kind": "in-session", request: RequestInSession, };

/**
 * What the page hears of the allows a file keeps: never which they are.
 */
export type KeptAllow = "none" | "goes-unasked";

export type ReadIn = "open-folder" | "code-folder";

/**
 * What an agent of a session asked, as the page read it.
 */
export type RequestInSession = { sessionId: string, tool?: string | null, nameIs: ToolName, toolKind?: string | null, review: Review,
/**
 * The files the request lists beside its arguments.
 */
listed: Array<string>,
/**
 * The tool's arguments, a JSON object as text.
 */
arguments: string,
/**
 * The name the session gave the Atlas server; null when it has none.
 */
atlasServer?: string | null, };

export type Review = "permission" | "ontology-write";

/**
 * Whether the tool's name is the call's own, or may be the words of a shell command.
 */
export type ToolName = "verified" | "stated";

/**
 * The concept files the turn has removed without a card.
 */
export type TurnRemovals = { "kind": "counted", soFar: number, } | { "kind": "rest-allowed", };
