// Generated from `src-tauri/src/library/page_write_judgement.rs` by ts-rs; do not edit. Regenerate with
// `WIKI_JUDGEMENT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml page_write_judgement::bindings`.

/**
 * What a permission request asks to write, and where.
 */
export type PageWriteRequest = {
/**
 * The open folder, absolute; it must be a granted vault.
 */
rootPath: string,
/**
 * The file the tool writes, absolute.
 */
filePath: string | null, toolKind: string | null,
/**
 * The tool's input: `content`, or `old_string`, `new_string` and `replace_all`.
 */
rawInput: Record<string, unknown>,
/**
 * A pass's own view of the folder, used instead of the disk; absent, the disk is read.
 */
held?: HeldPageView, };

/**
 * The page and the raw sources as a library pass knows them: what it read at its start with
 * what it has allowed since, which may not have reached the disk yet.
 */
export type HeldPageView = {
/**
 * The page's text, `null` for a page the pass does not hold.
 */
page: string | null, sources: Array<string>, };

/**
 * Why a page write could not be judged. The command fails with the code alone.
 */
export type PageJudgementError = "vault-root-not-granted" | "page-unreadable" | "folder-unreadable";

export type WikiPageProblemDetail = { key: string, values?: { [key in string]: string }, };

/**
 * One finding about a page: `message` is the English sentence agents read, `detail` the pieces a
 * screen retells it from.
 */
export type WikiPageProblem = { code: string, message: string,
/**
 * 1-based line in the file, when the finding is bound to one.
 */
line?: number, detail?: WikiPageProblemDetail, };

/**
 * A page write's verdict. `before` is the page it replaces, `null` for a new page or a whole-file
 * write judged without reading it.
 */
export type PageWriteVerdict = {
/**
 * Vault-relative `wiki/<slug>.md`.
 */
path: string, ok: boolean, problems: Array<WikiPageProblem>, text: string, before: string | null, };
