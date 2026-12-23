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
mod known;
mod lease;
mod load;
mod process_signal;
mod step_trail;
mod tracked_files;
mod worktrees;

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::acp::session::AcpSessions;
pub(crate) use agent_sessions::worktree_folders;
pub(crate) use fingerprint::{checkout_dir, common_dir, modified};
use known::Reading;
use worktrees::WorktreeRow;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkStatusSnapshot {
    /// `ready`, or why nothing was read: `ungranted`, `unreadable`, `not-repository`,
    /// `git-refused`, `git-missing`.
    status: String,
    /// The repository's top folder; the page watches it through `work_status_fingerprint`.
    root: String,
    /// `owner/name` from `origin` when it has that shape, else the folder name.
    repository: String,
    /// The remote host without user information, when `origin` names one.
    host: Option<String>,
    /// The branch merged rows are measured against.
    base_branch: Option<String>,
    /// Whether each worktree's `agentProcesses` is a read or this system has no way to read them,
    /// in which case an empty list does not mean no agent works there.
    agent_processes_read: Reading,
    /// Whether this system has a load source, told whether or not load is switched on.
    load_read: Reading,
    worktrees: Vec<WorktreeRow>,
}

impl WorkStatusSnapshot {
    fn unavailable(status: &str) -> Self {
        Self {
            status: status.into(),
            root: String::new(),
            repository: String::new(),
            host: None,
            base_branch: None,
            agent_processes_read: agent_processes::source_reading(),
            load_read: load::source_reading(),
            worktrees: vec![],
        }
    }
}

/// The repository the page chose, or the one its open vault lives in; both are source grants.
fn granted_root(repository_path: &str) -> Result<PathBuf, &'static str> {
    crate::canonical_source_root(repository_path).map_err(|reason| {
        if reason == "source-root-not-granted" {
            "ungranted"
        } else {
            "unreadable"
        }
    })
}

/// The pid of each running Atlas agent session, which the process reads credit to that session.
fn acp_pids(sessions: &AcpSessions) -> Vec<u32> {
    sessions
        .session_roots()
        .iter()
        .map(|(key, _)| key.pid())
        .collect()
}

#[tauri::command(async)]
pub fn work_status_read(
    sessions: State<'_, AcpSessions>,
    repository_path: String,
) -> WorkStatusSnapshot {
    crate::blocking::in_place(|| {
        let root = match granted_root(&repository_path) {
            Ok(root) => root,
            Err(status) => return WorkStatusSnapshot::unavailable(status),
        };
        let acp_roots = sessions.session_roots();
        let acp_pids: Vec<u32> = acp_roots.iter().map(|(key, _)| key.pid()).collect();
        let processes = agent_processes::agent_processes(&acp_pids);
        match worktrees::read_repository(&root, &acp_roots, processes.rows()) {
            Ok(read) => WorkStatusSnapshot {
                status: "ready".into(),
                root: read.root.to_string_lossy().into_owned(),
                repository: read.repository,
                host: read.host,
                base_branch: read.base_branch,
                agent_processes_read: processes.reading(),
                load_read: load::source_reading(),
                worktrees: read.rows,
            },
            Err(status) => WorkStatusSnapshot::unavailable(status),
        }
    })
}

/// A digest of the Git administrative files that change when a worktree is added, removed,
/// locked, unlocked or committed to, plus which agent works in which worktree; the page rereads
/// only when it differs. Spawns no process.
#[tauri::command(async)]
pub fn work_status_fingerprint(
    sessions: State<'_, AcpSessions>,
    repository_path: String,
) -> Option<String> {
    crate::blocking::in_place(|| {
        let root = granted_root(&repository_path).ok()?;
        let acp_pids = acp_pids(&sessions);
        fingerprint::admin_fingerprint(&root, agent_processes::agent_processes(&acp_pids).rows())
    })
}

/// What each Claude Code session in the repository's worktrees says of itself (waiting for its
/// person, working, or done replying) and how the last read of the list went. One
/// `claude agents --json` every ten seconds, or a second after a Claude Code process appears or
/// ends, with no network; `None` while one runs or while the person has the read switched off.
/// `read_serial` is the serial of the answer the page holds, a plain integer and nothing else: an
/// answer that has not changed since comes without rows. `steps` is true only from Running: with
/// the steps read on, its rows carry each agent's steps, read every 5 s; any other ask drops them.
#[tauri::command(async)]
pub fn work_status_agent_sessions(
    app: AppHandle,
    sessions: State<'_, AcpSessions>,
    repository_path: String,
    read_serial: Option<u64>,
    steps: bool,
) -> Option<agent_sessions::SessionsRead> {
    crate::blocking::in_place(|| {
        let root = granted_root(&repository_path).ok()?;
        let working_folder = app.path().app_data_dir().ok()?;
        let acp_pids = acp_pids(&sessions);
        agent_sessions::sessions_read(
            &root,
            agent_processes::agent_processes(&acp_pids).rows(),
            &working_folder,
            read_serial,
            steps,
        )
    })
}

/// Which Claude Code sessions stand in the worktree of the open folder, for Git's bar: each one's
/// state and that worktree's id, nothing else. The read, its pace and its switch are
/// `work_status_agent_sessions`'s; `None` while one runs, while the switch is off and outside a
/// repository the open folder's grant reaches.
#[tauri::command(async)]
pub fn git_agents_here(
    app: AppHandle,
    sessions: State<'_, AcpSessions>,
    vault_path: String,
    read_serial: Option<u64>,
) -> Option<agent_sessions::AgentsHere> {
    crate::blocking::in_place(|| {
        let top = open_worktree(&vault_path)?;
        let working_folder = app.path().app_data_dir().ok()?;
        let acp_pids = acp_pids(&sessions);
        agent_sessions::agents_here(
            &top,
            agent_processes::agent_processes(&acp_pids).rows(),
            &working_folder,
            read_serial,
        )
    })
}

/// The top of the worktree around the open folder, admitted as Git's own commands admit it. The
/// page asks every 2 s, so this looks for `.git` on the way up and starts no Git.
fn open_worktree(vault_path: &str) -> Option<PathBuf> {
    let vault = crate::git::validate_vault_dir(vault_path).ok()?;
    let top = vault
        .ancestors()
        .find(|folder| folder.join(".git").exists())?
        .to_path_buf();
    crate::git::trusted_root(&vault, top)
}

/// The person switched the session-list read on or off. Off holds in Rust, so no ask starts the
/// program, and the last list leaves memory.
#[tauri::command(async)]
pub fn work_status_set_agent_sessions_read(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_reading(on);
    });
}

/// One stamp per worktree from stats of its `HEAD`, `index` and reflog; the page reads a
/// worktree's activity again only when its stamp moves or on its beat. Spawns no process.
#[tauri::command(async)]
pub fn work_status_activity_stamps(repository_path: String) -> Option<BTreeMap<String, String>> {
    crate::blocking::in_place(|| activity::activity_stamps(&granted_root(&repository_path).ok()?))
}

/// What one worktree is doing: its newest commit subjects beyond the base branch and its
/// uncommitted files. Two `git` processes, one read at a time.
#[tauri::command(async)]
pub fn work_status_activity(
    repository_path: String,
    worktree_id: String,
    base_branch: Option<String>,
) -> Option<activity::WorktreeActivity> {
    crate::blocking::in_place(|| {
        let root = granted_root(&repository_path).ok()?;
        activity::read_activity(&root, &worktree_id, base_branch.as_deref())
    })
}

/// The steps of the last 15 minutes that started or changed after the answer of serial `since`, for
/// every session and subagent; from memory alone. `None` while the steps read is off.
#[tauri::command(async)]
pub fn work_status_step_trail(
    repository_path: String,
    since: Option<u64>,
) -> Option<step_trail::StepTrailRead> {
    crate::blocking::in_place(|| step_trail::read(&granted_root(&repository_path).ok()?, since))
}

/// Every tracked file of the listed worktrees among `worktree_ids` as one dot, laid out by folder
/// in `width` by `height` px. Only names of the folders drawn reach the page.
#[tauri::command(async)]
pub fn work_status_field(
    repository_path: String,
    worktree_ids: Vec<String>,
    width: u32,
    height: u32,
) -> Option<field::FieldRead> {
    crate::blocking::in_place(|| {
        let root = granted_root(&repository_path).ok()?;
        let side = |px: u32| px.clamp(field::MIN_SIDE_PX, field::MAX_SIDE_PX);
        field::read(&root, &worktree_ids, side(width), side(height))
    })
}

/// The names of the files one dot of field `generation` stands for, 8 at most.
#[tauri::command(async)]
pub fn work_status_field_names(
    repository_path: String,
    generation: u64,
    dot: u32,
) -> Option<Vec<String>> {
    crate::blocking::in_place(|| {
        field::names(&granted_root(&repository_path).ok()?, generation, dot)
    })
}

/// The files sessions opened or left uncommitted that changed after the answer of serial `since`,
/// on the dots of field `generation`; a join in memory.
#[tauri::command(async)]
pub fn work_status_field_lights(
    repository_path: String,
    generation: u64,
    since: Option<u64>,
) -> Option<field::FieldLightsRead> {
    crate::blocking::in_place(|| {
        field::lights(&granted_root(&repository_path).ok()?, generation, since)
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

/// A command reduced by the one rule the session files' steps use: the lead-in dropped, whole
/// arguments, secret-named values masked, at most 160 characters shown and 4,096 kept, its kind
/// when certain, and the target of an explicit `git push`. Pure: nothing is run or kept; off the
/// main thread, since a command may be 256 KiB.
#[tauri::command(async)]
pub fn work_status_command_line(command: String) -> command_line::CommandLineRead {
    crate::blocking::in_place(|| command_line::read_command(&command, None))
}

/// The person switched session names on or off. Off holds in Rust: the list is read without
/// names and the names held leave memory at once; on, they return with the next list read.
#[tauri::command(async)]
pub fn work_status_set_session_names(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_names(on);
    });
}

/// How many files changed in each drawn worktree, per 10 s step for the last hour, and when the
/// last change was. Watches the folders of `worktree_ids` that Git lists for the repository, one
/// watcher for all, and answers from memory; at most one `git check-ignore` per worktree in 10 s.
/// `None` while switched off, and on every platform but macOS.
#[tauri::command(async)]
pub fn work_status_file_pulse(
    repository_path: String,
    worktree_ids: Vec<String>,
) -> Option<file_pulse::PulseRead> {
    crate::blocking::in_place(|| {
        #[cfg(target_os = "macos")]
        {
            let root = granted_root(&repository_path).ok()?;
            file_pulse::pulse_read(
                agent_sessions::worktree_folders(&root),
                &worktree_ids,
                crate::app_shell::open_file_limit::soft_open_file_limit(),
                file_pulse::git_check,
            )
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (repository_path, worktree_ids);
            None
        }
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

/// Memory and CPU per session the page sends, by tool, and this Mac's memory, CPU and GPU, sampled at
/// most once in 4 s. For a session whose step start the page sends
/// (`step_starts_ms`, by pid), also the cores of the programs that step started. `None` while
/// switched off and while a sample runs; where this system has no load source, an unknown answer
/// with its reason.
#[tauri::command(async)]
pub fn work_status_load(
    sessions: State<'_, AcpSessions>,
    repository_path: String,
    session_pids: Option<Vec<u32>>,
    step_starts_ms: Option<HashMap<u32, i64>>,
) -> Option<load::LoadAnswer> {
    crate::blocking::in_place(|| {
        let root = granted_root(&repository_path).ok()?;
        let acp_pids = acp_pids(&sessions);
        let session_pids = session_pids.unwrap_or_default();
        load::load_read(
            &agent_sessions::worktree_folders(&root),
            load::Asked {
                root: &root,
                acp_pids: &acp_pids,
                session_pids: &session_pids,
                step_starts_ms: step_starts_ms.as_ref(),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unavailable_snapshot_says_what_this_system_can_read() {
        let sent =
            serde_json::to_value(WorkStatusSnapshot::unavailable("ungranted")).expect("serializes");
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        assert_eq!(
            sent["agentProcessesRead"],
            serde_json::json!({ "kind": "known" })
        );
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        assert_eq!(
            sent["agentProcessesRead"],
            serde_json::json!({ "kind": "unknown", "why": "no-source" })
        );
        #[cfg(target_os = "macos")]
        assert_eq!(sent["loadRead"], serde_json::json!({ "kind": "known" }));
        #[cfg(not(target_os = "macos"))]
        assert_eq!(
            sent["loadRead"],
            serde_json::json!({ "kind": "unknown", "why": "no-source" })
        );
    }
}
