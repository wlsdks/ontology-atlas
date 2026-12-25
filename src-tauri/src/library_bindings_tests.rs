//! The TypeScript copy of the Library's messages is generated from the Rust types by `ts-rs` and
//! committed; this test fails while the two differ. Regenerate with
//! `LIBRARY_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas library_bindings`.

use std::path::Path;

use folder_answers::library::{
    AlikeFolders, AnswerHistoryProblem, AnswerReview, AnswerReviews, AnswerStanding, CheckFinding,
    CheckFindingCode, CitedPlace, CitingPage, LibraryPage, LibraryQuestion, LibraryReader,
    LibraryReply, LibraryRows, LibrarySource, LibraryWriteUp, MeasuredSource, PageVerdict,
    PickedGroups, RoundCheck, RoundScope, SourceCompileState, SourceProgress, SourceProgressPoint,
    SourceProgressUnit, SourcesByState, SourcesTable, TableAsked, TableColumn, TableGrouping,
    TablePick, TableRow, TableRowKind, TableSort, WikiColumn, WikiRow, WikiRowGroup, WikiRowReason,
    WriteUpFreshness, ZoneOffset,
};
use ts_rs::{Config, TS};

use crate::library::file_hashing::FILES_PER_HASH_CALL_MAX;

const BINDINGS: &str = "src/shared/lib/open-vault/library-protocol.ts";
const WRITE_ENV: &str = "LIBRARY_WRITE_BINDINGS";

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
            "// Generated from `src-tauri/crates/folder-answers/src/library/` by ts-rs; do not edit.\n// Regenerate with `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas library_bindings`.\n\nimport type {{ Splice }} from './open-vault-protocol';\n"
        ),
        declaration::<LibraryReader>(&config),
        declaration::<ZoneOffset>(&config),
        declaration::<LibraryQuestion>(&config),
        declaration::<MeasuredSource>(&config),
        declaration::<CheckFinding>(&config),
        declaration::<CheckFindingCode>(&config),
        declaration::<TableAsked>(&config),
        declaration::<TableGrouping>(&config),
        declaration::<TableColumn>(&config),
        declaration::<TableSort>(&config),
        declaration::<TablePick>(&config),
        declaration::<RoundScope>(&config),
        declaration::<LibraryReply>(&config),
        declaration::<LibraryRows>(&config),
        declaration::<LibrarySource>(&config),
        declaration::<SourceCompileState>(&config),
        declaration::<LibraryWriteUp>(&config),
        declaration::<WriteUpFreshness>(&config),
        declaration::<LibraryPage>(&config),
        declaration::<AnswerStanding>(&config),
        declaration::<AnswerHistoryProblem>(&config),
        declaration::<AnswerReviews>(&config),
        declaration::<AnswerReview>(&config),
        declaration::<PageVerdict>(&config),
        declaration::<SourceProgress>(&config),
        declaration::<SourcesByState>(&config),
        declaration::<SourceProgressUnit>(&config),
        declaration::<SourceProgressPoint>(&config),
        declaration::<WikiColumn>(&config),
        declaration::<WikiRowGroup>(&config),
        declaration::<WikiRow>(&config),
        declaration::<WikiRowReason>(&config),
        declaration::<CitedPlace>(&config),
        declaration::<CitingPage>(&config),
        declaration::<SourcesTable>(&config),
        declaration::<TableRow>(&config),
        declaration::<TableRowKind>(&config),
        declaration::<AlikeFolders>(&config),
        declaration::<PickedGroups>(&config),
        declaration::<RoundCheck>(&config),
        format!(
            "/** The most files one `hash_vault_files` call names; a longer list goes in several. */\nexport const FILES_PER_HASH_CALL_MAX = {FILES_PER_HASH_CALL_MAX};\n"
        ),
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
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas library_bindings`"
    );
}

/// The question reads the page's fields and refuses one it does not know, so a renamed field fails
/// loudly instead of arriving empty.
#[test]
fn a_question_reads_the_page_s_fields_and_refuses_unknown_ones() {
    let asked = r#"{"asks":"rows","base":null,"measured":[]}"#;
    assert!(serde_json::from_str::<LibraryQuestion>(asked).is_ok());
    let renamed = asked.replace("\"base\"", "\"from\"");
    assert!(serde_json::from_str::<LibraryQuestion>(&renamed).is_err());
}
