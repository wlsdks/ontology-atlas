//! The TypeScript copy of this crate's answers is written from the Rust types by `ts-rs`.
//! After changing a type the page reads, write the file again with
//! `MAP_ANALYSIS_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p map-analysis-record bindings`.
#![allow(
    clippy::disallowed_methods,
    reason = "a test writes the committed TypeScript file when it is asked to"
)]

use std::path::Path;

use ts_rs::{Config, TS};

use crate::{
    MapAnalysis, MapAnalysisAreas, MapAnalysisConcepts, MapAnalysisOrigin, MapAnalysisRecordState,
    MapAnalysisShare, MappedShare, WidestShare,
};

const BINDINGS: &str = "src/shared/lib/vault-folder/native-vault/map-analysis-protocol.ts";
const WRITE_ENV: &str = "MAP_ANALYSIS_WRITE_BINDINGS";
const COMMAND: &str =
    "cargo test --manifest-path src-tauri/Cargo.toml -p map-analysis-record bindings";

fn declaration<T: TS>(config: &Config) -> String {
    let docs = T::docs().unwrap_or_default();
    format!("{docs}export {}\n", T::decl(config))
}

fn generated() -> String {
    let config = Config::new().with_large_int("number");
    [
        format!("// Generated from `src-tauri/crates/map-analysis-record/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 {COMMAND}`.\n"),
        declaration::<MapAnalysisShare>(&config),
        declaration::<MappedShare>(&config),
        declaration::<WidestShare>(&config),
        declaration::<MapAnalysisAreas>(&config),
        declaration::<MapAnalysisConcepts>(&config),
        declaration::<MapAnalysisOrigin>(&config),
        declaration::<MapAnalysis>(&config),
        declaration::<MapAnalysisRecordState>(&config),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(BINDINGS);
    let generated = generated();
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).expect("the TypeScript file is written");
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 {COMMAND}`"
    );
}
