//! The TypeScript copy of the validation questions and answers, generated from the Rust types;
//! this test fails while the two differ. Regenerate with
//! `VALIDATION_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml validation::bindings`.

use std::path::Path;

use folder_answers::validation::{
    CodeEntry, CodeRange, DocumentCollection, DocumentDraft, DocumentIssue, DocumentLists,
    DocumentProblems, FirstDocuments, IssueSeverity, ListCounts, MeaningGaps, MisfiledReference,
    NOTE_UNKNOWN, NOTE_UNREAD, NotMappedNote, PositionSet, ProblemCounts, ReviewQueueReason,
    ReviewQueueRow, ReviewStanding, ValidationAnswer, ValidationQuestion,
};
use ts_rs::{Config, TS};
use vault_document::schema::folder_for_kind;

const BINDINGS: &str = "src/shared/lib/open-vault/validation-protocol.ts";
const WRITE_ENV: &str = "VALIDATION_WRITE_BINDINGS";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

/// The kinds with a folder of their own, for the address a kind change shows while it is typed.
fn kind_folders() -> String {
    let rows: Vec<String> = vault_document::schema::KNOWN_KINDS
        .iter()
        .filter(|kind| !folder_for_kind(kind).is_empty())
        .map(|kind| {
            format!(
                "  {kind}: '{}',\n",
                folder_for_kind(kind).trim_end_matches('/')
            )
        })
        .collect();
    format!(
        "/** The folder a document of each kind lives in; any other kind lives at the folder's root. */\nexport const KIND_FOLDERS: Readonly<Record<string, string>> = {{\n{}}};\n",
        rows.concat()
    )
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/crates/folder-answers/src/validation/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml validation::bindings`.\nimport type {{ NotMappedAreas }} from './open-vault-protocol';\n"
        ),
        declaration::<ValidationQuestion>(&config),
        declaration::<ValidationAnswer>(&config),
        declaration::<ProblemCounts>(&config),
        declaration::<DocumentDraft>(&config),
        declaration::<DocumentProblems>(&config),
        declaration::<DocumentIssue>(&config),
        declaration::<IssueSeverity>(&config),
        declaration::<MisfiledReference>(&config),
        declaration::<DocumentCollection>(&config),
        declaration::<DocumentLists>(&config),
        declaration::<ListCounts>(&config),
        declaration::<FirstDocuments>(&config),
        declaration::<PositionSet>(&config),
        declaration::<MeaningGaps>(&config),
        declaration::<ReviewQueueRow>(&config),
        declaration::<ReviewQueueReason>(&config),
        declaration::<ReviewStanding>(&config),
        declaration::<NotMappedNote>(&config),
        declaration::<CodeEntry>(&config),
        declaration::<CodeRange>(&config),
        format!(
            "/** Why a question has no answer. */\nexport type ValidationRefusal = '{NOTE_UNKNOWN}' | '{NOTE_UNREAD}';\n"
        ),
        kind_folders(),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(BINDINGS);
    let generated = generated_bindings();
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml validation::bindings`"
    );
}
