#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use crate::detection::command_lookup::{candidate_bin_dirs, resolve_command};
use crate::install::setup::commands::{self, app_data_dir};
use crate::install::setup::with_programs_here;
use std::collections::HashMap;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Reads only, and asks no agent for its sign-in: the page asks the person's own terminal. With
/// `probe_login` it also looks for the chats Atlas held before.
#[tauri::command(async)]
pub fn acp_detect_runtimes(
    app: tauri::AppHandle,
    probe_login: Option<bool>,
) -> Result<Vec<crate::detection::AgentRuntimeStatus>, String> {
    actor_kit::blocking::in_place(|| {
        with_programs_here(&app_data_dir(&app)?, |search| {
            Ok(crate::detection::detect_for_app(
                search,
                probe_login.unwrap_or(false),
            ))
        })
    })
}

/// The person's own program `command`, to be run once: with the folders it was found among, as the PATH of an
/// app that was opened from the Dock has none of them. `None` where it is not here.
pub fn program_here(app: &tauri::AppHandle<impl tauri::Runtime>, command: &str) -> Option<Command> {
    let app_data = app.path().app_data_dir().ok()?;
    let managed_node_bin = crate::install::node::managed_node_bin_dir(&app_data);
    let (program, path) = with_programs_here(&app_data, |search| {
        let dirs = candidate_bin_dirs(
            search.home,
            search.path_env,
            search.disk,
            Some(&crate::install::cli::managed_cli_bin_dir(&app_data)),
            managed_node_bin.as_deref(),
        );
        let program = resolve_command(command, &dirs, search.disk);
        (program, std::env::join_paths(&dirs).unwrap_or_default())
    });
    let mut command = Command::new(program?);
    machine_calls::no_console::hide_console(&mut command);
    command.env("PATH", path);
    Some(command)
}

/// Only known values are sent: `received`/`total` for the Node download, npm's last
/// actual line as `note`, never an invented percentage.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInstallProgress {
    runtime_id: String,
    /// The screen owns the wording.
    job: &'static str,
    stage: &'static str,
    received: Option<u64>,
    total: Option<u64>,
    note: Option<String>,
    /// Epoch ms, so an old completion is not shown as fresh.
    at: u64,
}

/// Contract with the TS side: a wrong payload key discards every event silently,
/// so the test pins the serialized keys.
const AGENT_INSTALL_PROGRESS_EVENT: &str = "agent-install://progress";

/// The settings sheet unmounts when closed and one-shot `done` would be missed, so the
/// process that owns the install keeps the last state per tool.
#[derive(Default)]
pub struct AgentInstallProgressState {
    /// Per tool, or one install overwrites another's completion.
    last: Mutex<HashMap<String, AgentInstallProgress>>,
}

impl AgentInstallProgress {
    fn at_stage(runtime_id: &str, job: &'static str, stage: &'static str) -> Self {
        Self {
            runtime_id: runtime_id.to_string(),
            job,
            stage,
            received: None,
            total: None,
            note: None,
            at: now_ms(),
        }
    }
}

fn now_ms() -> u64 {
    ::confined_files::epoch_milliseconds(std::time::SystemTime::now())
        .max(0)
        .cast_unsigned()
}

fn send_install_progress(app: &tauri::AppHandle, payload: AgentInstallProgress) {
    // Record first, or a screen asking right after the event reads a stale value.
    if let Some(state) = app.try_state::<AgentInstallProgressState>()
        && let Ok(mut last) = state.last.lock()
    {
        last.insert(payload.runtime_id.clone(), payload.clone());
    }
    let _ = app.emit(AGENT_INSTALL_PROGRESS_EVENT, payload);
}

/// The screen asks once on remount so a completion is not missed.
#[tauri::command]
pub fn acp_install_progress(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Option<AgentInstallProgress> {
    let state = app.try_state::<AgentInstallProgressState>()?;
    let last = state.last.lock().ok()?;
    last.get(&runtime_id).cloned()
}

/// `None` means an unlisted platform.
#[tauri::command]
pub fn acp_node_plan() -> Option<String> {
    crate::install::node::managed_node_plan()
}

/// Only on a click, after showing the source, inside `<app-data>/runtimes/node`, with a
/// pinned version and a verified hash.
#[tauri::command(async)]
pub fn acp_install_node(app: tauri::AppHandle, runtime_id: String) -> Result<(), String> {
    actor_kit::blocking::in_place_to_the_end(|| {
        let app_data = app_data_dir(&app)?;
        let at_stage = |stage| AgentInstallProgress::at_stage(&runtime_id, "node", stage);
        let report = |stage: &'static str, received: Option<u64>, total: Option<u64>| {
            let progress = AgentInstallProgress {
                received,
                total,
                ..at_stage(stage)
            };
            send_install_progress(&app, progress);
        };
        let outcome = commands::install_node(&app, &runtime_id, &app_data, &report);
        send_install_progress(&app, at_stage(last_stage(&outcome)));
        outcome.map_err(|failure| failure.to_string())
    })?
}

fn last_stage<T, E>(outcome: &Result<T, E>) -> &'static str {
    if outcome.is_ok() { "done" } else { "failed" }
}

/// The screen shows the raw command before the press; `None` leaves only the guide link.
#[tauri::command]
pub fn acp_install_plan(app: tauri::AppHandle, runtime_id: String) -> Option<String> {
    let app_data = app_data_dir(&app).ok()?;
    crate::install::cli::managed_install_command(&runtime_id, &app_data)
}

/// Only on a user press, after `acp_install_plan` showed the command, under `--prefix
/// <app-data>/managed-node`, pinned by `INSTALLABLE_CLI`; the installed program must answer before
/// the install counts.
#[tauri::command(async)]
pub fn acp_install_cli(app: tauri::AppHandle, runtime_id: String) -> Result<(), String> {
    actor_kit::blocking::in_place_to_the_end(|| {
        let package = crate::install::cli::installable_package(&runtime_id)
            .ok_or_else(|| format!("not-installable:{runtime_id}"))?;
        let app_data = app_data_dir(&app)?;
        // The bundled npm is the fallback when the system has none.
        let managed_node_bin = crate::install::node::managed_node_bin_dir(&app_data);
        let (npm, child_path) = with_programs_here(&app_data, |search| {
            let dirs = candidate_bin_dirs(
                search.home,
                search.path_env,
                search.disk,
                None,
                managed_node_bin.as_deref(),
            );
            // Never by name: a GUI app's PATH differs from the shell's.
            let npm = resolve_command("npm", &dirs, search.disk);
            (npm, std::env::join_paths(&dirs).unwrap_or_default())
        });
        let mut command = Command::new(npm.ok_or("npm-missing")?);
        machine_calls::no_console::hide_console(&mut command);
        command
            // The folder the app was started in may be gone, and npm then ends at once.
            .current_dir(std::env::temp_dir())
            .args(crate::install::cli::managed_install_args(
                package, &app_data,
            ))
            .env("PATH", &child_path)
            .stdin(Stdio::null());

        let at_stage = |stage| AgentInstallProgress::at_stage(&runtime_id, "cli", stage);
        send_install_progress(&app, at_stage("installing"));
        // The tool's own lines are pushed as they come, never invented percentages.
        let line = |text: &str| {
            let progress = AgentInstallProgress {
                note: Some(text.to_string()),
                ..at_stage("installing")
            };
            send_install_progress(&app, progress);
        };
        let outcome = commands::install_program(&app, &runtime_id, &app_data, command, &line);
        send_install_progress(&app, at_stage(last_stage(&outcome)));
        outcome.map_err(|failure| failure.to_string())
    })?
}

#[cfg(test)]
mod agent_install_progress_tests {
    use super::*;

    // `rename_all = "camelCase"` is the contract: the screen
    // (`src/features/agent-install/model/agent-install.ts`) filters by `payload.runtimeId`, and a
    // wrong key discards every event silently.
    #[test]
    fn progress_payload_uses_the_keys_the_screen_reads() {
        let json = serde_json::to_value(AgentInstallProgress {
            received: Some(26_043_779),
            total: Some(52_087_559),
            ..AgentInstallProgress::at_stage("claude-acp", "node", "downloading")
        })
        .expect("progress payload should serialize");

        let object = json.as_object().expect("payload should be a JSON object");
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "at",
                "job",
                "note",
                "received",
                "runtimeId",
                "stage",
                "total"
            ],
            "key differs from the one the UI reads, so progress would vanish"
        );
        assert_eq!(object["runtimeId"], "claude-acp");
        assert_eq!(object["received"], 26_043_779u64);
        // Unknown is null, not absent; the screen decides on percentages from it.
        assert!(object["note"].is_null());
    }

    /// The page subscribes by this name in TypeScript; a renamed constant would leave it
    /// listening to nothing, with no error on either side.
    #[test]
    fn progress_event_name_matches_the_listener() {
        let listen = format!("listen<AgentInstallProgress>('{AGENT_INSTALL_PROGRESS_EVENT}'");
        assert!(
            include_str!("../../../../src/features/agent-install/model/agent-install.ts")
                .contains(&listen),
            "the page listens for {AGENT_INSTALL_PROGRESS_EVENT}"
        );
    }
}
