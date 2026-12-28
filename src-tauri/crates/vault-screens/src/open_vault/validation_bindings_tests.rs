//! The TypeScript copy of the validation questions and answers, generated from the Rust types;
//! this test fails while the two differ. Regenerate with
//! `VALIDATION_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens validation::bindings`.

use std::path::Path;

use folder_answers::validation::{
    BesideNote, BesideTie, CodeEntry, CodeRange, DocumentCollection, DocumentDraft, DocumentIssue,
    DocumentLists, DocumentProblems, DocumentWithError, HeadFault, IssueSeverity, ListCounts,
    MeaningGaps, MisfiledReference, NOTES_PER_QUESTION_MAX, NotMappedNote, NoteDetails,
    NoteHeading, PositionSet, ProblemCounts, ReviewQueueReason, ReviewQueueRow, ReviewStanding,
    UnreadLine, ValidationAnswer, ValidationQuestion,
};
use ts_rs::{Config, TS};
use vault_document::schema::{CONTAINMENT_LISTS, MAP_KINDS, folder_for_kind};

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

/// The kinds the map draws, for a screen that names or colours one.
fn map_kinds() -> String {
    let kinds: Vec<String> = MAP_KINDS.iter().map(|kind| format!("'{kind}'")).collect();
    format!(
        "/** The kinds the map draws, in the order its records count them. */\nexport const MAP_CONCEPT_KINDS = [{}] as const;\n",
        kinds.join(", ")
    )
}

/// The lists a holder names its parts in, for a form that shows the key while a person types.
fn containment_lists() -> String {
    let rows: Vec<String> = CONTAINMENT_LISTS
        .iter()
        .map(|list| {
            let holders: Vec<String> = list
                .holders
                .iter()
                .map(|holder| format!("'{holder}'"))
                .collect();
            format!(
                "  {{ list: '{}', kind: '{}', holders: [{}] }},\n",
                list.list,
                list.kind,
                holders.join(", ")
            )
        })
        .collect();
    format!(
        "/** Each list a holder names its parts in: the kind the list holds and the kinds that keep it. */\nexport const CONTAINMENT_LISTS = [\n{}] as const;\n",
        rows.concat()
    )
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/crates/folder-answers/src/validation/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens validation::bindings`.\nimport type {{ NotMappedAreas }} from './open-vault-protocol';\n"
        ),
        declaration::<ValidationQuestion>(&config),
        declaration::<ValidationAnswer>(&config),
        declaration::<ProblemCounts>(&config),
        declaration::<DocumentWithError>(&config),
        declaration::<DocumentDraft>(&config),
        declaration::<DocumentProblems>(&config),
        declaration::<DocumentIssue>(&config),
        declaration::<IssueSeverity>(&config),
        declaration::<MisfiledReference>(&config),
        declaration::<UnreadLine>(&config),
        declaration::<HeadFault>(&config),
        declaration::<DocumentCollection>(&config),
        declaration::<DocumentLists>(&config),
        declaration::<ListCounts>(&config),
        declaration::<PositionSet>(&config),
        declaration::<MeaningGaps>(&config),
        declaration::<ReviewQueueRow>(&config),
        declaration::<ReviewQueueReason>(&config),
        declaration::<ReviewStanding>(&config),
        declaration::<NotMappedNote>(&config),
        declaration::<NoteDetails>(&config),
        declaration::<NoteHeading>(&config),
        declaration::<BesideNote>(&config),
        declaration::<BesideTie>(&config),
        declaration::<CodeEntry>(&config),
        declaration::<CodeRange>(&config),
        format!(
            "/** The most notes one question may name; `askInParts` asks a longer list in parts. */\nexport const NOTES_PER_QUESTION_MAX = {NOTES_PER_QUESTION_MAX};\n"
        ),
        kind_folders(),
        map_kinds(),
        containment_lists(),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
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
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens validation::bindings`"
    );
}
