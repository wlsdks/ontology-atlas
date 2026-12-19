//! The TypeScript copy of this crate's answers is written from the Rust types by `ts-rs`.
//! After changing a type the page reads, write the file again with
//! `AGENT_FILES_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-file-scan bindings`.
#![allow(
    clippy::disallowed_methods,
    reason = "a test writes the committed TypeScript file when it is asked to"
)]

use std::path::Path;

use ts_rs::{Config, TS};

use crate::experiments::{
    ExperimentRecord, ExperimentRecords, ExperimentText, FollowUp, Metric, NotReadReason,
    RecordNotRead, Verdict,
};
use crate::{
    AgentFileScan, CheckScript, DeclarationOrigin, GitHook, HookConfigFacts, HookFact,
    HookScriptRef, HookStatus, NamedText, ScanProgress, ScanStage, ScannedFile, ScopeDeclaration,
    SkipReason, SkippedPath,
};

const BINDINGS: &str = "src/shared/lib/project-source/agent-file-scan-protocol.ts";
const WRITE_ENV: &str = "AGENT_FILES_WRITE_BINDINGS";
const COMMAND: &str = "cargo test --manifest-path src-tauri/Cargo.toml -p agent-file-scan bindings";

fn declaration<T: TS>(config: &Config) -> String {
    let docs = T::docs().unwrap_or_default();
    format!("{docs}export {}\n", T::decl(config))
}

fn generated() -> String {
    let config = Config::new().with_large_int("number");
    [
        format!("// Generated from `src-tauri/crates/agent-file-scan/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 {COMMAND}`.\n"),
        declaration::<ScannedFile>(&config),
        declaration::<HookStatus>(&config),
        declaration::<HookScriptRef>(&config),
        declaration::<HookFact>(&config),
        declaration::<HookConfigFacts>(&config),
        declaration::<CheckScript>(&config),
        declaration::<DeclarationOrigin>(&config),
        declaration::<ScopeDeclaration>(&config),
        declaration::<GitHook>(&config),
        declaration::<NamedText>(&config),
        declaration::<SkipReason>(&config),
        declaration::<SkippedPath>(&config),
        declaration::<AgentFileScan>(&config),
        declaration::<ScanStage>(&config),
        declaration::<ScanProgress>(&config),
        declaration::<Verdict>(&config),
        declaration::<Metric>(&config),
        declaration::<FollowUp>(&config),
        declaration::<ExperimentRecord>(&config),
        declaration::<NotReadReason>(&config),
        declaration::<RecordNotRead>(&config),
        declaration::<ExperimentRecords>(&config),
        declaration::<ExperimentText>(&config),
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
