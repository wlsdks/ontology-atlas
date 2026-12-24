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
pub(crate) mod asked_repository;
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
mod switch;
mod tracked_files;
mod unread;
mod worktrees;

use std::path::PathBuf;

use atlas_contract::{Budget, Fetch};
use tauri::{AppHandle, Manager, Runtime, State};

use crate::acp::session::AcpSessions;
#[cfg(test)]
pub(crate) use agent_sessions::start_no_program;
pub(crate) use agent_sessions::worktree_folders;
use asked_repository::AskedRepository;
pub(crate) use fingerprint::{checkout_dir, common_dir, modified};
use machine_calls::process_key::ProcessKey;

/// The pid of each running Atlas agent session, which the process reads credit to that session.
fn acp_pids(sessions: &AcpSessions) -> Vec<u32> {
    pids_of(&sessions.session_roots())
}

fn pids_of(sessions: &[(ProcessKey, PathBuf)]) -> Vec<u32> {
    sessions.iter().map(|(key, _)| key.pid()).collect()
}

/// Which Claude Code sessions stand in the worktree of the open folder, for Git's bar: each one's
/// state and that worktree's id, nothing else. The read, its pace and its switch are
/// `work_status_agent_sessions`'s; `None` while one runs, until the person's choice to read is here,
/// while the running programs are not known and outside a repository the open folder's grant reaches.
#[tauri::command(async)]
pub fn git_agents_here(
    app: AppHandle,
    vault_path: String,
    read_serial: Option<u64>,
) -> Option<agent_sessions::AgentsHere> {
    crate::blocking::in_place(|| {
        agents_for_git(&running::Running::of(&app), &vault_path, read_serial)
    })
}

fn agents_for_git(
    running: &running::Running,
    vault_path: &str,
    read_serial: Option<u64>,
) -> Option<agent_sessions::AgentsHere> {
    // First of all: no process is listed either for a read the person has not switched on.
    if !agent_sessions::list_is_on() {
        return None;
    }
    let top = open_worktree(vault_path)?;
    let budget = Budget::of(<operations::WorkStatusAgentSessions as Fetch>::DEADLINE);
    let agents = running
        .agents_outside(&running.agent_pids(), &budget)
        .ok()?;
    agent_sessions::agents_here(
        &top,
        &agent_processes::of_now(agents)?,
        running.data_folder.as_deref()?,
        read_serial,
    )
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

/// Sends one `SIGTERM` to the dev server that offer `offer_id` names, after reading its identity
/// again, and answers what became of it. The page never names a process.
#[tauri::command(async)]
pub fn work_status_stop_server(
    app: AppHandle,
    sessions: State<'_, AcpSessions>,
    repository_path: AskedRepository,
    offer_id: u64,
) -> Option<dev_server_stop::ServerStop> {
    crate::blocking::in_place(|| {
        let root = repository_path.granted().ok()?;
        let log_folder = app.path().app_data_dir().ok()?;
        let acp_pids = acp_pids(&sessions);
        let offers = running::offers_of(&app);
        dev_server_stop::stop(&offers, &root, offer_id, &acp_pids, &log_folder)
    })
}

/// The person switched the steps read on or off (on by default, on the page). Off holds in Rust: the session
/// files are read without tool names, inputs or results, and every step held leaves memory.
#[tauri::command(async)]
pub fn work_status_set_steps_read(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_steps_read(on);
    });
}

/// The person switched session names on or off. Off holds in Rust: the list is read without
/// names and the names held leave memory at once; on, they return with the next list read.
#[tauri::command(async)]
pub fn work_status_set_session_names(on: bool) {
    crate::blocking::in_place(|| {
        agent_sessions::set_names(on);
    });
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

/// Load is read now (switched on and the screen visible) or not. Off holds in Rust and drops every
/// reading and offer held, so the first figures after it have no CPU rate.
#[tauri::command]
pub async fn work_status_set_load<R: Runtime>(app: AppHandle<R>, on: bool) {
    running::switch_load(&app, on).await;
}
