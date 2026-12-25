//! The TypeScript copy of the baseline's messages is generated from the Rust types by `ts-rs` and
//! committed; this test fails while the two differ. Regenerate with
//! `TASK_BASELINE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting task_baseline::bindings`.

use std::path::Path;

use ts_rs::{Config, TS};

use super::{AskedDocument, BaselineDocument, CaptureFailure, MAX_DOCUMENTS, TaskBaselineReply};

const BINDINGS: &str = "src/features/acp-session/model/task-baseline-protocol.ts";
const WRITE_ENV: &str = "TASK_BASELINE_WRITE_BINDINGS";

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
            "// Generated from `src-tauri/crates/agent-hosting/src/acp/task_baseline.rs` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting task_baseline::bindings`.\n"
        ),
        declaration::<AskedDocument>(&config),
        declaration::<BaselineDocument>(&config),
        declaration::<CaptureFailure>(&config),
        declaration::<TaskBaselineReply>(&config),
        format!(
            "/** The most notes one baseline reads. */\nexport const TASK_BASELINE_MAX_DOCUMENTS = {MAX_DOCUMENTS};\n"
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
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting task_baseline::bindings`"
    );
}

/// The command's documents read the page's fields and refuse one they do not know, so a renamed
/// field fails loudly instead of arriving empty.
#[test]
fn asked_documents_read_the_page_s_fields_and_refuse_unknown_ones() {
    let asked: Vec<AskedDocument> =
        serde_json::from_str(r#"[{"slug":"a","path":"a.md"},{"slug":"b","path":null}]"#).unwrap();
    assert_eq!(asked[0].path.as_deref(), Some("a.md"));
    assert_eq!(asked[1].path, None);
    assert!(serde_json::from_str::<AskedDocument>(r#"{"slug":"a","path":"a.md","x":1}"#).is_err());
}
