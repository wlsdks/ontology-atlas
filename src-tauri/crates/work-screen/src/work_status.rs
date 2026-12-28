//! Work status: which agent session holds which worktree of a chosen repository, read from Git,
//! from the pids that worktree locks name, from the working folders of agent programs, and from
//! Claude Code's own session list.
//!
//! What stands beside that reading has a crate each: `session-reading`, `computer-load`,
//! `worktree-files`, `worktree-cleanup` and `build-output-clearing`. [`Owners`] gives each the one
//! owner of the running processes, and [`register`] puts them all behind one door.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

mod fingerprint;
pub(crate) mod operations;
mod owners;
mod worktrees;

use session_reading::agent_sessions;
use session_reading::agent_sessions::for_git::agents_for_git;
use tauri::{AppHandle, Runtime};
use worktree_files::file_pulse;

pub use agents_at_work::running;
pub use build_output_clearing::build_output;
pub use computer_load::load::overview;
#[cfg(target_os = "macos")]
pub use computer_load::load_choice::LoadChoice;
#[cfg(feature = "test-hooks")]
pub use computer_load::process_signal::{SignalSender, Stops};
pub use owners::{Owners, register};
pub use session_reading::agent_sessions::{begun_among, holds_conversation};
#[cfg(target_os = "macos")]
pub use session_reading::agent_sessions::{
    config_homes, every_home, list_choice_in, may_ask, when_switched,
};

/// Which Claude Code sessions stand in the worktrees of the open repository, for Git: each one's state
/// and its worktree's id, and the id of the open folder's own worktree, nothing else. The read, its pace and its switch are
/// `work_status_agent_sessions`'s; `None` while one runs, until the person's choice to read is here,
/// while the running programs are not known and outside a repository the open folder's grant reaches.
#[tauri::command(async)]
pub fn git_agents_here(
    app: AppHandle,
    vault_path: String,
    read_serial: Option<u64>,
) -> Option<agent_sessions::AgentsHere> {
    actor_kit::blocking::in_place(|| {
        agents_for_git(&running::Running::of(&app), &vault_path, read_serial)
    })
}

/// The person switched the session-list read on or off. Off holds in Rust, so no ask starts the
/// program, and the last list leaves memory.
#[tauri::command(async)]
pub fn work_status_set_agent_sessions_read<R: tauri::Runtime>(app: tauri::AppHandle<R>, on: bool) {
    actor_kit::blocking::in_place(|| {
        agent_sessions::set_reading(on);
        #[cfg(target_os = "macos")]
        if let Some(choice) = tauri::Manager::try_state::<agent_sessions::ListChoice>(&app) {
            choice.follow();
        }
        #[cfg(not(target_os = "macos"))]
        let _ = &app;
    });
}

/// The person switched the steps read on or off (on by default, on the page). Off holds in Rust: the session
/// files are read without tool names, inputs or results, and every step held leaves memory.
#[tauri::command(async)]
pub fn work_status_set_steps_read(on: bool) {
    actor_kit::blocking::in_place(|| {
        agent_sessions::set_steps_read(on);
    });
}

/// The person switched session names on or off. Off holds in Rust: the list is read without
/// names and the names held leave memory at once; on, they return with the next list read.
#[tauri::command(async)]
pub fn work_status_set_session_names(on: bool) {
    actor_kit::blocking::in_place(|| {
        agent_sessions::set_names(on);
    });
}

/// Work status was hidden: the watcher stops, and the counts wait for it to be shown again. Rust
/// also ends a watcher nobody asked for in 10 s, so a page that vanished leaves none running.
#[tauri::command(async)]
pub fn work_status_pause_file_pulse() {
    actor_kit::blocking::in_place(|| {
        file_pulse::stop_watching();
    });
}

/// The person switched the file-change pulse on or off. Off stops the watcher, drops every count,
/// and holds in Rust, so no ask starts it again.
#[tauri::command(async)]
pub fn work_status_set_file_pulse(on: bool) {
    actor_kit::blocking::in_place(|| {
        file_pulse::set_watching(on);
    });
}

/// Whom a switch of load is for.
#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LoadSwitch {
    /// The person switched it on and the screen is visible.
    Work,
    /// The person switched it on, whatever is visible: what the panel under the menu-bar item obeys.
    MenuBarPanel,
}

/// Load may be read now or not. Off holds in Rust and drops every reading and offer held, so the first
/// figures after it have no CPU rate. The panel reads only while it stands open, so "on" starts nothing
/// for it.
#[tauri::command]
pub async fn work_status_set_load<R: Runtime>(app: AppHandle<R>, of: LoadSwitch, on: bool) {
    match of {
        LoadSwitch::Work => running::switch_load(&app, running::LoadReader::Work, on).await,
        LoadSwitch::MenuBarPanel => {
            #[cfg(target_os = "macos")]
            if let Some(choice) = tauri::Manager::try_state::<LoadChoice>(&app) {
                actor_kit::blocking::in_place(|| choice.follow(on));
            }
            if !on {
                running::switch_load(&app, running::LoadReader::MenuBarPanel, false).await;
            }
        }
    }
}
