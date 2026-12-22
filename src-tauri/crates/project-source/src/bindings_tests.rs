//! The TypeScript copy of this crate's answers is written from the Rust types by `ts-rs`.
//! After changing a type the page reads, write the file again with
//! `PROJECT_SOURCE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p project-source bindings`.
#![allow(
    clippy::disallowed_methods,
    reason = "a test writes the committed TypeScript file when it is asked to"
)]

use std::path::Path;

use ts_rs::{Config, TS};

use crate::{
    GoneProjectSource, LooseElement, ProjectSourceActionId, ProjectSourceBinding,
    ProjectSourceBindings, ProjectSourceCurrentness, ProjectSourceFailure, ProjectSourceGap,
    ProjectSourceGapId, ProjectSourceMeasurement, ProjectSourceNextAction, ProjectSourceReadStatus,
    ProjectSourceReading, ProjectSourceRepair, ProjectSourceScope, ProjectSourceStatus,
    ProjectSourceView, ProposalConfidence, ProposalSupport, ProposedProjectSource, ScopeDocument,
    SourceKind,
};

const BINDINGS: &str = "src/shared/lib/project-source/project-source-protocol.ts";
const WRITE_ENV: &str = "PROJECT_SOURCE_WRITE_BINDINGS";
const COMMAND: &str = "cargo test --manifest-path src-tauri/Cargo.toml -p project-source bindings";

fn declaration<T: TS>(config: &Config) -> String {
    let docs = T::docs().unwrap_or_default();
    format!("{docs}export {}\n", T::decl(config))
}

fn generated() -> String {
    let config = Config::new();
    [
        format!("// Generated from `src-tauri/crates/project-source/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 {COMMAND}`.\n"),
        declaration::<ScopeDocument>(&config),
        declaration::<LooseElement>(&config),
        declaration::<ProjectSourceScope>(&config),
        declaration::<SourceKind>(&config),
        declaration::<ProjectSourceReadStatus>(&config),
        declaration::<ProjectSourceStatus>(&config),
        declaration::<ProjectSourceCurrentness>(&config),
        declaration::<ProjectSourceGapId>(&config),
        declaration::<ProjectSourceActionId>(&config),
        declaration::<ProjectSourceGap>(&config),
        declaration::<ProjectSourceNextAction>(&config),
        declaration::<ProjectSourceView>(&config),
        declaration::<ProjectSourceRepair>(&config),
        declaration::<ProjectSourceReading>(&config),
        declaration::<ProjectSourceBinding>(&config),
        declaration::<GoneProjectSource>(&config),
        declaration::<ProjectSourceBindings>(&config),
        declaration::<ProposalConfidence>(&config),
        declaration::<ProposalSupport>(&config),
        declaration::<ProposedProjectSource>(&config),
        declaration::<ProjectSourceFailure>(&config),
        declaration::<ProjectSourceMeasurement>(&config),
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
