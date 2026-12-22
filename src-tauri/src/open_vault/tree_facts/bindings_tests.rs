//! The TypeScript copy of the tree facts' messages is generated from the Rust types by `ts-rs`
//! and committed; this test fails while the two differ. Regenerate with
//! `TREE_FACTS_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml tree_facts::bindings`.

use std::path::Path;

use folder_answers::listed_folder::ListedFolder;
use folder_answers::picked_folder::PickedFolder;
use folder_answers::project_outline::{OutlineFolder, OutlineOf, ProjectOutline};
use folder_answers::tree_facts::{
    CapabilityFacts, ConceptHolding, ConceptIndex, DocumentsGroup, DocumentsSort, DomainFacts,
    FolderOrder, MapCounts, MapKindCounts, ProjectFacts, ReaderLanguage, RealmCrossing, RealmFacts,
    RelatedNote, RelatedNoteReason, TreeFactsQuestion, TreeFactsReply, VaultMapSummary,
};
use ts_rs::{Config, TS};

use crate::open_vault::picked_folder::OpenedFolder;
use crate::vault_agent_tools::code_reach::{CodeReach, ConnectedCode};

const BINDINGS: &str = "src/shared/lib/open-vault/tree-facts-protocol.ts";
const WRITE_ENV: &str = "TREE_FACTS_WRITE_BINDINGS";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/crates/folder-answers/src/tree_facts.rs` by ts-rs; do not edit.\n// Regenerate with `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml tree_facts::bindings`.\nimport type {{ FolderContents }} from './open-vault-protocol';\n"
        ),
        declaration::<TreeFactsQuestion>(&config),
        declaration::<TreeFactsReply>(&config),
        declaration::<ReaderLanguage>(&config),
        declaration::<ConceptIndex>(&config),
        declaration::<MapCounts>(&config),
        declaration::<ConceptHolding>(&config),
        declaration::<RealmFacts>(&config),
        declaration::<RealmCrossing>(&config),
        declaration::<ProjectFacts>(&config),
        declaration::<DomainFacts>(&config),
        declaration::<CapabilityFacts>(&config),
        declaration::<DocumentsGroup>(&config),
        declaration::<DocumentsSort>(&config),
        declaration::<FolderOrder>(&config),
        declaration::<RelatedNote>(&config),
        declaration::<RelatedNoteReason>(&config),
        declaration::<VaultMapSummary>(&config),
        declaration::<MapKindCounts>(&config),
        declaration::<ListedFolder>(&config),
        declaration::<PickedFolder>(&config),
        declaration::<OpenedFolder>(&config),
        declaration::<ConnectedCode>(&config),
        declaration::<CodeReach>(&config),
        declaration::<OutlineOf>(&config),
        declaration::<ProjectOutline>(&config),
        declaration::<OutlineFolder>(&config),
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
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml tree_facts::bindings`"
    );
}

/// The question reads the page's fields and refuses one it does not know, so a renamed field fails
/// loudly instead of arriving empty.
#[test]
fn a_question_reads_the_page_s_fields_and_refuses_unknown_ones() {
    let asked = r#"{"list":"related-notes","names":["store"],"title":null,"limit":5}"#;
    assert!(serde_json::from_str::<TreeFactsQuestion>(asked).is_ok());
    let renamed = asked.replace("\"title\"", "\"name\"");
    assert!(serde_json::from_str::<TreeFactsQuestion>(&renamed).is_err());
}
