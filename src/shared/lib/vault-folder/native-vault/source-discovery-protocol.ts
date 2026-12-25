// Generated from `src-tauri/crates/source-library/src/library/` by ts-rs; do not edit. Regenerate with
// `SOURCE_DISCOVERY_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library source_discovery`.

/**
 * Why a walk passes a file over, in the words the skipped line uses.
 */
export type DiscoverySkipReason = "secretName" | "licence" | "notDocument" | "agentInstructions" | "unread";

export type SourceCandidate = {
/**
 * The walked folder, absolute.
 */
rootPath: string,
/**
 * The walked folder's name on screen.
 */
rootLabel: string, relativePath: string, name: string, extension: string, size: number, mtime: number, };

export type SourceDiscoveryReport = { candidates: Array<SourceCandidate>,
/**
 * The walk stopped at its cap: silent truncation would read as the complete list.
 */
truncated: boolean, unreadableRoots: Array<string>,
/**
 * The projects' code folders that were asked, by label.
 */
walkedRoots: Array<string>, };
