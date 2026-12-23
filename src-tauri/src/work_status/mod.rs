//! Work status: which agent session holds which worktree of a chosen repository, read from Git,
//! from the pids that worktree locks name, from the working folders of agent programs, and from
//! Claude Code's own session list; while visible, from macOS's file-change notices and from the
//! memory, CPU and listening ports of the person's programs. Two things act, each on a press:
//! `cleanup` fetches and removes merged worktrees and branches, and `dev_server_stop` writes a line
//! to `server-stop.log` and then sends one `SIGTERM` to a dev server Atlas did not start. Nothing
//! else here writes, and any other process signalled is one Atlas started.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

mod activity;
mod agent_processes;
mod agent_sessions;
pub(crate) mod cleanup;
mod command_line;
#[cfg(test)]
mod contract_samples;
mod dev_server_stop;
mod field;
mod file_pulse;
mod fingerprint;
mod git_read;
mod lease;
mod load;
pub(crate) mod operations;
mod process_signal;
pub(crate) mod running;
mod step_trail;
mod tracked_files;
mod unread;
mod worktrees;

use std::collections::{BTreeMap, HashMap};
use std::convert::Infallible;
use std::path::PathBuf;

use atlas_contract::{Fetch, Fetches};
use tauri::{AppHandle, Manager, Runtime, State};

use crate::acp::session::AcpSessions;
use crate::child_process::process_key::ProcessKey;
#[cfg(test)]
pub(crate) use agent_sessions::start_no_program;
pub(crate) use agent_sessions::worktree_folders;
pub(crate) use fingerprint::{common_dir, modified};
use operations::{
    WorkStatusActivity, WorkStatusActivityInput, WorkStatusActivityStamps,
    WorkStatusActivityStampsInput, WorkStatusAgentSessions, WorkStatusAgentSessionsInput,
    WorkStatusCommandLine, WorkStatusCommandLineInput, WorkStatusField, WorkStatusFieldInput,
    WorkStatusFieldLights, WorkStatusFieldLightsInput, WorkStatusFieldNames,
    WorkStatusFieldNamesInput, WorkStatusFilePulse, WorkStatusFilePulseInput,
    WorkStatusFingerprint, WorkStatusFingerprintInput, WorkStatusLoad, WorkStatusLoadInput,
    WorkStatusRead, WorkStatusReadInput, WorkStatusSnapshot, WorkStatusStepTrail,
    WorkStatusStepTrailInput,
};
use running::Running;
use unread::Unread;

/// The repository the page chose, or the one its open vault lives in; both are source grants.
fn granted_root(repository_path: &str) -> Result<PathBuf, Unread> {
    crate::canonical_source_root(repository_path).map_err(|reason| {
        if reason == "source-root-not-granted" {
            Unread::Ungranted
        } else {
            Unread::Unreadable
        }
    })
}

/// The pid of each running Atlas agent session, which the process reads credit to that session.
fn acp_pids(sessions: &AcpSessions) -> Vec<u32> {
    pids_of(&sessions.session_roots())
}

fn pids_of(sessions: &[(ProcessKey, PathBuf)]) -> Vec<u32> {
    sessions.iter().map(|(key, _)| key.pid()).collect()
}

/// The command of a read, which the catalogue answers first: both give the read's one answer.
fn fetched<F, R>(app: &AppHandle<R>, input: F::Input) -> F::Output
where
    F: Fetch<Failure = Infallible>,
    R: Runtime,
    Running: Fetches<F>,
{
    let Ok(answer) = Running::of(app).fetch(input);
    answer
}

#[tauri::command(async)]
pub fn work_status_read<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
) -> WorkStatusSnapshot {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusRead, R>(&app, WorkStatusReadInput { repository_path })
    })
}

#[tauri::command(async)]
pub fn work_status_fingerprint<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
) -> Option<String> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusFingerprint, R>(&app, WorkStatusFingerprintInput { repository_path })
    })
}

#[tauri::command(async)]
pub fn work_status_agent_sessions<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    read_serial: Option<u64>,
    steps: bool,
) -> Option<agent_sessions::SessionsRead> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusAgentSessions, R>(
            &app,
            WorkStatusAgentSessionsInput {
                repository_path,
                read_serial,
                steps,
            },
        )
    })
}

/// The person switched the session-list read on or off. Off holds in Rust, so no ask starts the
/// program, and the last list leaves memory.
#[tauri::command(async)]
pub fn work_status_set_agent_sessions_read(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_reading(on);
    });
}

#[tauri::command(async)]
pub fn work_status_activity_stamps<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
) -> Option<BTreeMap<String, String>> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusActivityStamps, R>(
            &app,
            WorkStatusActivityStampsInput { repository_path },
        )
    })
}

#[tauri::command(async)]
pub fn work_status_activity<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    worktree_id: String,
    base_branch: Option<String>,
) -> Option<activity::WorktreeActivity> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusActivity, R>(
            &app,
            WorkStatusActivityInput {
                repository_path,
                worktree_id,
                base_branch,
            },
        )
    })
}

#[tauri::command(async)]
pub fn work_status_step_trail<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    since: Option<u64>,
) -> Option<step_trail::StepTrailRead> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusStepTrail, R>(
            &app,
            WorkStatusStepTrailInput {
                repository_path,
                since,
            },
        )
    })
}

#[tauri::command(async)]
pub fn work_status_field<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    worktree_ids: Vec<String>,
    width: u32,
    height: u32,
) -> Option<field::FieldRead> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusField, R>(
            &app,
            WorkStatusFieldInput {
                repository_path,
                worktree_ids,
                width,
                height,
            },
        )
    })
}

#[tauri::command(async)]
pub fn work_status_field_names<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    generation: u64,
    dot: u32,
) -> Option<Vec<String>> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusFieldNames, R>(
            &app,
            WorkStatusFieldNamesInput {
                repository_path,
                generation,
                dot,
            },
        )
    })
}

#[tauri::command(async)]
pub fn work_status_field_lights<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    generation: u64,
    since: Option<u64>,
) -> Option<field::FieldLightsRead> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusFieldLights, R>(
            &app,
            WorkStatusFieldLightsInput {
                repository_path,
                generation,
                since,
            },
        )
    })
}

/// Sends one `SIGTERM` to the dev server that offer `offer_id` names, after reading its identity
/// again, and answers what became of it. The page never names a process.
#[tauri::command(async)]
pub fn work_status_stop_server(
    app: AppHandle,
    sessions: State<'_, AcpSessions>,
    repository_path: String,
    offer_id: u64,
) -> Option<dev_server_stop::ServerStop> {
    crate::blocking::in_place(|| {
        let root = granted_root(&repository_path).ok()?;
        let log_folder = app.path().app_data_dir().ok()?;
        let acp_pids = acp_pids(&sessions);
        dev_server_stop::stop(&root, offer_id, &acp_pids, &log_folder)
    })
}

/// The person switched the steps read on or off (on by default). Off holds in Rust: the session
/// files are read without tool names, inputs or results, and every step held leaves memory.
#[tauri::command(async)]
pub fn work_status_set_steps_read(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_steps_read(on);
    });
}

#[tauri::command(async)]
pub fn work_status_command_line<R: Runtime>(
    app: AppHandle<R>,
    command: String,
) -> command_line::CommandLineRead {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusCommandLine, R>(&app, WorkStatusCommandLineInput { command })
    })
}

/// The person switched session names on or off. Off holds in Rust: the list is read without
/// names and the names held leave memory at once; on, they return with the next list read.
#[tauri::command(async)]
pub fn work_status_set_session_names(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_names(on);
    });
}

#[tauri::command(async)]
pub fn work_status_file_pulse<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    worktree_ids: Vec<String>,
) -> Option<file_pulse::PulseRead> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusFilePulse, R>(
            &app,
            WorkStatusFilePulseInput {
                repository_path,
                worktree_ids,
            },
        )
    })
}

/// Work status was hidden: the watcher stops, and the counts wait for it to be shown again. Rust
/// also ends a watcher nobody asked for in 10 s, so a page that vanished leaves none running.
#[tauri::command(async)]
pub fn work_status_pause_file_pulse() {
    crate::blocking::in_place(|| {
        file_pulse::stop_watching();
    });
}

/// The person switched the file-change pulse on or off. Off stops the watcher, drops every count,
/// and holds in Rust, so no ask starts it again.
#[tauri::command(async)]
pub fn work_status_set_file_pulse(on: bool) {
    crate::blocking::in_place(|| {
        file_pulse::set_watching(on);
    });
}

#[tauri::command(async)]
pub fn work_status_load<R: Runtime>(
    app: AppHandle<R>,
    repository_path: String,
    session_pids: Option<Vec<u32>>,
    step_starts_ms: Option<HashMap<u32, i64>>,
) -> Option<load::LoadAnswer> {
    crate::blocking::in_place(|| {
        fetched::<WorkStatusLoad, R>(
            &app,
            WorkStatusLoadInput {
                repository_path,
                session_pids,
                step_starts_ms,
            },
        )
    })
}

/// Load is read now (switched on and the screen visible) or not. Off holds in Rust and drops every
/// sample held, so the first sample after it has no CPU figure.
#[tauri::command(async)]
pub fn work_status_set_load(on: bool) {
    crate::blocking::in_place(|| {
        load::set_reading(on);
    });
}
