// Generated from `src-tauri/crates/granted-vault/src/save_over.rs` and
// `src-tauri/crates/vault-screens/src/open_vault/edit/protocol.rs` by ts-rs; do not edit. Regenerate with `VAULT_EDIT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::edit::bindings`.

/**
 * What the page says a save replaces. A save that cannot say it has read a copy that is too old or
 * incomplete, and is not made.
 */
export type SaveOver = { "text": string } | { "readAt": number } | "newFile" | "uncheckedAppRecord";

/**
 * What an edit of a note's keys, or its move, is asked for: the reader may hold no text of the note,
 * only the time of the version on the screen.
 */
export type EditOf = { "seenAt": number } | "preview";

/**
 * A value inside a one-level map.
 */
export type MemberValue = boolean | number | string;

/**
 * One member of a map value, in the order the editor gives it.
 */
export type MapMember = { key: string, value: MemberValue, };

/**
 * What a key is set to; `null` removes it.
 */
export type KeyValue = null | boolean | number | string | Array<string> | Array<MapMember>;

/**
 * One key the editor sets or removes, in order.
 */
export type KeyUpdate = { key: string, value: KeyValue, };

/**
 * An entry a kind change moved from one of a referrer's lists to another.
 */
export type MovedListEntry = { reference: string, from: string, to: string, };

/**
 * An entry a kind change left where it was, because the referrer keeps no list for the new kind.
 */
export type KeptListEntry = { reference: string,
/**
 * `domains`, `capabilities`, `elements` or `domain`.
 */
key: string, };

/**
 * What a rename or a kind change did to one note that names the changed one.
 */
export type ReferrerOutcome = { slug: string, moved: Array<MovedListEntry>, kept: Array<KeptListEntry>,
/**
 * It could not be read or rewritten, or its write failed; the file is as it was.
 */
failed: boolean, };

/**
 * What a save wrote.
 */
export type EditReply = {
/**
 * Every note this save wrote, the saved one first; empty when nothing changed.
 */
written: Array<string>,
/**
 * The exact text the saved note was given; absent when a key or body save wrote nothing, and
 * after a rename.
 */
text?: string, referrers: Array<ReferrerOutcome>, };

/**
 * A note's display name in one locale.
 */
export type DisplayName = { locale: string, name: string, };

/**
 * A node a person creates.
 */
export type NewNodeRequest = { kind: string, title: string, domain?: string, displayNames: Array<DisplayName>,
/**
 * `human` from a screen that proves a person; absent is unknown.
 */
createdBy?: string,
/**
 * Text after the title heading.
 */
description?: string,
/**
 * The last part of the address a person chose; absent takes it from the title.
 */
slug?: string,
/**
 * Further keys the note starts with, set after the kind's own.
 */
keys?: Array<KeyUpdate>, };

/**
 * A new note: where it is and what it holds.
 */
export type NewFileReply = { slug: string, text: string, };

/**
 * One side of a relation the meaning editor writes: its type in the editor's words (`isA`,
 * `dependsOn`, `contains`, `relates`), the node it leads to and that node's kind.
 */
export type RelationSide = { relation: string, target: string, targetKind?: string, };

/**
 * A relation written with a key edit: `to` is written, replacing `from` when it is another one;
 * `from` alone is removed. `why` becomes the note about `to`'s target.
 */
export type RelationRequest = { from?: RelationSide, to?: RelationSide, why?: string, };

/**
 * The title heading a rename follows: renamed only while it still reads `previous`.
 */
export type HeadingRename = { previous: string, next: string, };

/**
 * Why a save was refused, as the code a screen branches on; the words follow after `: `.
 */
export type EditErrorCode = "identity-uid" | "identity-history" | "identity-kind" | "already-exists" | "case-only-rename" | "invalid-title" | "edit-refused";
