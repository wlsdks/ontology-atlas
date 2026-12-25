//! The TypeScript copy of the evidence answers' messages is generated from the Rust types by `ts-rs`
//! and committed; this test fails while the two differ. Regenerate with
//! `EVIDENCE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::evidence::bindings`.

use std::path::Path;

use folder_answers::evidence::{
    ChangedConcept, CodeSource, ConceptCodeFolder, ConceptsOfCodeFolder, DatedNotes,
    DocDatesQuestion, DocDatesReply, EvidenceQuestion, EvidenceReply, FILE_PATH_BYTES_MAX,
    FILES_PER_QUESTION_MAX, FileAnswer, FileMark, FileReason, LinkedCodeFile, MovedCode,
    NotLookedAt, RecentConcept, StaleNote, UntoldConcept,
};
use ts_rs::{Config, TS};

const BINDINGS: &str = "src/shared/lib/open-vault/evidence-protocol.ts";
const WRITE_ENV: &str = "EVIDENCE_WRITE_BINDINGS";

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
            "// Generated from `src-tauri/crates/folder-answers/src/evidence.rs` by ts-rs; do not edit.\n// Regenerate with `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::evidence::bindings`.\n"
        ),
        declaration::<EvidenceQuestion>(&config),
        declaration::<EvidenceReply>(&config),
        declaration::<ConceptCodeFolder>(&config),
        declaration::<ConceptsOfCodeFolder>(&config),
        declaration::<LinkedCodeFile>(&config),
        declaration::<FileAnswer>(&config),
        declaration::<FileMark>(&config),
        declaration::<FileReason>(&config),
        declaration::<NotLookedAt>(&config),
        format!(
            "/** The most files one `concepts-of` question may name. */\nexport const FILES_PER_QUESTION_MAX = {FILES_PER_QUESTION_MAX};\n"
        ),
        format!(
            "/** The most bytes of UTF-8 a path in one may have. */\nexport const FILE_PATH_BYTES_MAX = {FILE_PATH_BYTES_MAX};\n"
        ),
        declaration::<CodeSource>(&config),
        declaration::<ChangedConcept>(&config),
        declaration::<UntoldConcept>(&config),
        declaration::<StaleNote>(&config),
        declaration::<MovedCode>(&config),
        declaration::<DocDatesQuestion>(&config),
        declaration::<DocDatesReply>(&config),
        declaration::<DatedNotes>(&config),
        declaration::<RecentConcept>(&config),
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
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::evidence::bindings`"
    );
}

/// The question reads the page's fields and refuses one it does not know, so a renamed field fails
/// loudly instead of arriving empty.
#[test]
fn a_question_reads_the_page_s_fields_and_refuses_unknown_ones() {
    let asked = r#"{"ask":"concepts-of","paths":["src/a.ts"],"from":null,"project":null}"#;
    assert!(serde_json::from_str::<EvidenceQuestion>(asked).is_ok());
    let renamed = asked.replace("\"project\"", "\"of\"");
    assert!(serde_json::from_str::<EvidenceQuestion>(&renamed).is_err());
}
