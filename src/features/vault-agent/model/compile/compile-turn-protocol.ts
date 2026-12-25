// Generated from `src-tauri/crates/vault-agent/src/llm/agent_turn/compile/` by ts-rs; do not edit. Regenerate with
// `AGENT_TURN_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-agent agent_turn::compile::bindings`.

import type { TurnErrorCode } from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * One raw source the Library lists.
 */
export type CompileSource = {
/**
 * From the folder's root: `sources/plan.md`.
 */
path: string, format: string, };

/**
 * One wiki page the Library lists, furniture left out.
 */
export type CompilePage = {
/**
 * From the folder's root, without `.md`.
 */
slug: string, title: string, };

/**
 * One Compile turn, asked for when the person presses Compile.
 */
export type CompileTurnRequest = { vaultPath: string,
/**
 * The address the person set up.
 */
baseUrl: string, model: string,
/**
 * The brief the model is given, which the audit log records as the question.
 */
brief: string,
/**
 * The sources the brief names.
 */
targets: Array<string>,
/**
 * Pages whose sources changed since they were written.
 */
reviewPages: Array<string>,
/**
 * Every source a read may open; a read of any other path is refused.
 */
sources: Array<CompileSource>,
/**
 * Every page that exists; a nested or non-ASCII page is reached only through this list.
 */
pages: Array<CompilePage>, };

/**
 * `compile_turn`'s arguments besides the event channel. `request_id` is a ticket from
 * `llm_chat_prepare`, which Stop cancels.
 */
export type CompileTurnArgs = { requestId: string, turn: CompileTurnRequest, };

/**
 * Why a source could not be given to the model.
 */
export type CompileSourceRefusal = "needs-a-parser" | "unknown-format" | "not-in-this-folder" | "path-refused" | "unreadable";

/**
 * A page as it was read, with the time of the version the text came from.
 */
export type PageSnapshot = { text: string,
/**
 * Whole milliseconds since 1970, as the WebView's `lastModified`.
 */
mtime: number, };

/**
 * What keeps a proposed page from being written: `message` is the sentence the model reads, and
 * `detail` names the one in `wiki.problem` a person reads, with its pieces.
 */
export type ProposalProblem = { code: string, message: string, detail: { key: string, values?: { [key in string]: string } }, };

export type ProposalSection = { name: string, entries: number, };

export type UnreadSource = { path: string, refusal: CompileSourceRefusal, truncated: boolean, };

/**
 * One page the model proposed. Nothing is written until the person presses Allow.
 */
export type WikiPageProposal = { path: string, slug: string, title: string,
/**
 * The exact text that would be written, kept when there are problems so the card can show it.
 */
page: string,
/**
 * The page this replaces; `null` for a new one.
 */
existing: PageSnapshot | null,
/**
 * Nothing is wrong with it, so it may be written.
 */
ok: boolean, problems: Array<ProposalProblem>, sections: Array<ProposalSection>, citationCount: number, sourcesRead: Array<string>, sourcesUnreadable: Array<UnreadSource>,
/**
 * Sources read only up to the character cap.
 */
sourcesTruncated: Array<string>, };

/**
 * How a Compile turn ended. A turn that was stopped or failed proposes nothing.
 */
export type CompileTurnEnd = { "kind": "done", proposals: Array<WikiPageProposal>, } | { "kind": "cancelled" } | { "kind": "failed", code: TurnErrorCode,
/**
 * The runner's own sentence, shown in brackets.
 */
detail: string | null, };

/** Pages one turn may propose, and sources its prompt names. */
export const COMPILE_SOURCES_PER_TURN = 3;

/** Formats the local model reads as text. */
export const READABLE_SOURCE_FORMATS: readonly string[] = [
  'md',
  'markdown',
  'txt',
  'text',
  'csv',
  'tsv',
  'json',
  'html',
  'htm',
];

/** Formats the local model is refused by name, because they need a parser. */
export const PARSER_SOURCE_FORMATS: readonly string[] = [
  'pdf',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'xls',
  'xlsx',
  'key',
  'pages',
  'numbers',
  'rtf',
  'odt',
  'ods',
  'odp',
];
