//! `src/shared/contract/work-status.ts` is written from the types Running's reads answer with, by
//! `ts-rs`, and committed; this test fails while the two differ.

use std::path::Path;

use ts_rs::{Config, TS};

use super::work_status_read::{SnapshotStatus, WorkStatusSnapshot};
use crate::work_status::activity::{ChangedFile, CommitLine, WorktreeActivity};
use crate::work_status::agent_processes::{AgentTool, TerminalProgram};
use crate::work_status::agent_sessions::parse::SessionState;
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::agent_sessions::session_facts::{
    AgentStep, AgentSteps, SubagentRun, SubagentsRead, SubagentsStatus, ToolUseStep,
};
use crate::work_status::agent_sessions::{ReadStatus, SessionRow, SessionsRead};
use crate::work_status::command_line::{CommandLineRead, PushTarget, StepKind, StepLine};
use crate::work_status::field::{
    FieldFolder, FieldLeaf, FieldLight, FieldLightHand, FieldLightsRead, FieldRead, FieldStatus,
    FieldUncommitted, FolderKind,
};
use crate::work_status::file_pulse::PulseRead;
use crate::work_status::file_pulse::counts::{PulseStep, WorktreePulse};
use crate::work_status::load::attribute::{LoadGroup, SessionLoad, ToolGroup};
use crate::work_status::load::ports::{PortHolder, PortRow, ServerStopOffer};
use crate::work_status::load::programs::{OutsideProgram, OutsidePrograms, ProgramSum};
use crate::work_status::load::source::Pressure;
use crate::work_status::load::{LoadAnswer, LoadRead, LoadStatus, MacLoad};
use crate::work_status::step_trail::{
    HandKey, StepFile, StepTrailHand, StepTrailRead, TrailLine, TrailStep,
};
use crate::work_status::tracked_files::Act;
use crate::work_status::unread::Unread;
use crate::work_status::worktrees::lock::{LockState, LockTool};
use crate::work_status::worktrees::{Standing, WorktreeLock, WorktreeProcess, WorktreeRow};

const GENERATED: &str = "src/shared/contract/work-status.ts";
const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types";

fn declaration<T: TS>(config: &Config) -> String {
    let docs = T::docs().unwrap_or_default();
    format!("{docs}export {}\n", T::decl(config))
}

fn generated() -> String {
    let config = Config::new().with_large_int("number");
    let config = &config;
    [
        format!("// Generated from `src-tauri/src/work_status/`; do not edit. Regenerate with\n// `{COMMAND}`.\nimport type {{ Reading }} from './reading';\n"),
        declaration::<WorkStatusSnapshot>(config),
        declaration::<SnapshotStatus>(config),
        declaration::<Unread>(config),
        declaration::<WorktreeRow>(config),
        declaration::<Standing>(config),
        declaration::<WorktreeLock>(config),
        declaration::<LockState>(config),
        declaration::<LockTool>(config),
        declaration::<WorktreeProcess>(config),
        declaration::<AgentTool>(config),
        declaration::<TerminalProgram>(config),
        declaration::<WorktreeActivity>(config),
        declaration::<CommitLine>(config),
        declaration::<ChangedFile>(config),
        declaration::<PlainText>(config),
        declaration::<SessionsRead>(config),
        declaration::<ReadStatus>(config),
        declaration::<SessionRow>(config),
        declaration::<SessionState>(config),
        declaration::<SubagentsRead>(config),
        declaration::<SubagentsStatus>(config),
        declaration::<SubagentRun>(config),
        declaration::<ToolUseStep>(config),
        declaration::<AgentSteps>(config),
        declaration::<AgentStep>(config),
        declaration::<CommandLineRead>(config),
        declaration::<PushTarget>(config),
        declaration::<StepLine>(config),
        declaration::<StepKind>(config),
        declaration::<StepTrailRead>(config),
        declaration::<StepTrailHand>(config),
        declaration::<HandKey>(config),
        declaration::<TrailStep>(config),
        declaration::<TrailLine>(config),
        declaration::<StepFile>(config),
        declaration::<Act>(config),
        declaration::<FieldRead>(config),
        declaration::<FieldStatus>(config),
        declaration::<FieldFolder>(config),
        declaration::<FolderKind>(config),
        declaration::<FieldLeaf>(config),
        declaration::<FieldLightsRead>(config),
        declaration::<FieldLight>(config),
        declaration::<FieldLightHand>(config),
        declaration::<FieldUncommitted>(config),
        declaration::<PulseRead>(config),
        declaration::<WorktreePulse>(config),
        declaration::<PulseStep>(config),
        declaration::<LoadAnswer>(config),
        declaration::<LoadRead>(config),
        declaration::<LoadStatus>(config),
        declaration::<SessionLoad>(config),
        declaration::<LoadGroup>(config),
        declaration::<ToolGroup>(config),
        declaration::<MacLoad>(config),
        declaration::<Pressure>(config),
        declaration::<PortRow>(config),
        declaration::<PortHolder>(config),
        declaration::<ServerStopOffer>(config),
        declaration::<OutsidePrograms>(config),
        declaration::<OutsideProgram>(config),
        declaration::<ProgramSum>(config),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(GENERATED);
    let generated = generated();
    if std::env::var_os("ATLAS_WRITE_CONTRACT").is_some() {
        std::fs::write(&path, &generated).expect("the TypeScript file is written");
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{GENERATED} differs from the Rust types; run `{COMMAND}`"
    );
}
