// Generated from `src-tauri/crates/source-library/src/library/note_vault.rs` by ts-rs; do not edit. Regenerate with
// `NOTE_VAULT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library note_vault::bindings`.

import type { DiscoverySkipReason } from './source-discovery-protocol';

/**
 * The vault the person chose, as the page may name it back.
 */
export type NoteVaultPick = {
/**
 * The string a scan sends back; only the vault Rust remembers answers to it.
 */
vaultKey: string,
/**
 * The vault folder's own name, which its copy folder takes.
 */
name: string, };

/**
 * A note against its copy at the same path under the landing folder.
 */
export type NoteVaultChange = "new" | "changed" | "same" | "edited" | "unrecorded";

export type NoteVaultFile = {
/**
 * The offer the page sends back to copy this file.
 */
path: string,
/**
 * Where the copy lands under `sources/`: `obsidian/<vault>/…`.
 */
relativePath: string, size: number, change: NoteVaultChange,
/**
 * The offer that puts the note over an `unrecorded` copy as the scan saw it. The page sends it
 * only where the person chose the vault's version; `null` for every other change.
 */
replacePath: string | null, };

/**
 * The notes at the top of the vault (`folder` null) or under one first-level folder.
 */
export type NoteVaultRow = { folder: string | null,
/**
 * A copy of one of its files is already there, so a second bring starts with it ticked.
 * Never in a folder only recognised by its bytes: the person then ticks anew.
 */
broughtBefore: boolean, files: Array<NoteVaultFile>, };

export type NoteVaultScanState = "ready" | "empty" | "unreadable" | "holdsOpenFolder";

export type NoteVaultScanProgress = {
/**
 * Files met so far, copyable or not.
 */
files: number, };

export type NoteVaultScan = {
/**
 * The vault folder's name.
 */
vault: string,
/**
 * `sources/obsidian/<vault>`, relative to the open folder; `<vault> (2)` when another
 * vault's copies hold that name.
 */
landing: string, state: NoteVaultScanState,
/**
 * A `.git` entry sits in the open folder or a folder above it.
 */
inGitWorkTree: boolean,
/**
 * The landing folder holds this vault's earlier copies.
 */
broughtBefore: boolean,
/**
 * Top-level notes first, then first-level folders by lowercase name; a row with nothing
 * to copy is left out.
 */
rows: Array<NoteVaultRow>,
/**
 * The folder with this vault's name holds copies Atlas cannot match to it, so its first copies
 * go to a numbered folder.
 */
nameTaken: boolean,
/**
 * Files in the landing folder no longer in the vault; they stay.
 */
gone: number,
/**
 * Files agents load as instructions that an earlier bring copied to the landing folder, by
 * their paths below it. Nothing replaces or removes them.
 */
instructionCopies: Array<string>,
/**
 * iCloud placeholders and files whose bytes are not on this Mac, counted and never opened.
 */
icloudOnly: number,
/**
 * The first 1,000 files and folders left out for each reason, a folder with a `/` at its
 * end; `skippedCounts` counts them all.
 */
skipped: Array<{ relativePath: string, reason: DiscoverySkipReason, }>, skippedCounts: { secretName: number, licence: number, notDocument: number, agentInstructions: number, unread: number, },
/**
 * The walk stopped at 20,000 files or 200,000 entries.
 */
truncated: boolean, };
