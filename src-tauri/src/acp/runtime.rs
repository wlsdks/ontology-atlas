#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use crate::acp::clearing::{NotCleared, Users, Why, once_nothing_runs};
use crate::acp::install::adapter::{self, AdapterFetches, AdapterReadiness};
use crate::acp::install::answers::AgentPrograms;
use crate::acp::install::failure::InstallError;
use crate::acp::install::setup::commands as setup;
use crate::acp::isolation::SignInPress;
use crate::acp::{self, doctor};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Reads only. With `probe_login` it briefly launches each CLI and reads the exit code;
/// the screen calls once without it to draw fast, then again to correct.
#[tauri::command(async)]
pub(crate) fn acp_detect_runtimes(
    app: tauri::AppHandle,
    probe_login: Option<bool>,
) -> Vec<acp::detection::AcpRuntimeStatus> {
    crate::blocking::in_place(|| {
        let (_, list_dir, read_text, login_ok) = acp::detection::login_probe::real_probe();
        let app_data = app.path().app_data_dir().ok();
        let programs = AgentPrograms::here(app_data.as_deref());
        let is_executable = |path: &std::path::Path| programs.count(path);
        let skip = |_: &str, _: &std::path::Path, _: &[&str], _: &str| None;
        let probe = acp::detection::command_lookup::FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: if probe_login.unwrap_or(false) {
                &login_ok
            } else {
                &skip
            },
        };
        let home = crate::home::home_folder();
        let path = std::env::var_os("PATH");
        acp::detection::detect_for_app(
            home.as_deref(),
            path.as_deref(),
            &probe,
            app_data.as_deref(),
        )
    })
}

/// Only known values are sent: `received`/`total` for the Node download, npm's last
/// actual line as `note`, never an invented percentage.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AcpInstallProgress {
    runtime_id: String,
    /// The screen owns the wording.
    job: &'static str,
    stage: &'static str,
    received: Option<u64>,
    total: Option<u64>,
    note: Option<String>,
    /// The setup's step number, step count and step kind; `None` for every other job.
    step: Option<usize>,
    steps: Option<usize>,
    step_kind: Option<&'static str>,
    /// Epoch ms, so an old completion is not shown as fresh.
    at: u64,
}

/// Contract with the TS side: a wrong payload key discards every event silently,
/// so the test pins the serialized keys.
const ACP_INSTALL_PROGRESS_EVENT: &str = "acp-install://progress";

/// The settings sheet unmounts when closed and one-shot `done` would be missed, so the
/// process that owns the install keeps the last state per tool.
#[derive(Default)]
pub(crate) struct AcpInstallProgressState {
    /// Per tool, or one install overwrites another's completion.
    last: Mutex<HashMap<String, AcpInstallProgress>>,
}

impl AcpInstallProgress {
    pub(crate) fn at_stage(runtime_id: &str, job: &'static str, stage: &'static str) -> Self {
        Self {
            runtime_id: runtime_id.to_string(),
            job,
            stage,
            received: None,
            total: None,
            note: None,
            step: None,
            steps: None,
            step_kind: None,
            at: now_ms(),
        }
    }

    /// The agent whose install this tells of; `None` for a chat's own fetch of its connector.
    pub(crate) fn install_of(&self) -> Option<&str> {
        (self.job != "adapter").then_some(&*self.runtime_id)
    }
}

fn emit_install_progress(
    app: &tauri::AppHandle,
    runtime_id: &str,
    job: &'static str,
    stage: &'static str,
    received: Option<u64>,
    total: Option<u64>,
    note: Option<String>,
) {
    let progress = AcpInstallProgress {
        received,
        total,
        note,
        ..AcpInstallProgress::at_stage(runtime_id, job, stage)
    };
    send_install_progress(app, progress);
}

fn now_ms() -> u64 {
    ::confined_files::epoch_milliseconds(std::time::SystemTime::now())
        .max(0)
        .cast_unsigned()
}

/// The setup's progress on the same event: `job: "setup"`, the step and its place in the run,
/// and the run's download bytes so far in `received`/`total`.
pub(crate) fn setup_progress(
    runtime_id: &str,
    stage: &'static str,
    progress: Option<&acp::install::setup::run::Progress>,
) -> AcpInstallProgress {
    AcpInstallProgress {
        runtime_id: runtime_id.to_string(),
        job: "setup",
        stage,
        received: progress.and_then(|p| p.done),
        total: progress.and_then(|p| p.total),
        note: progress.and_then(|p| p.note.clone()),
        step: progress.map(|p| p.step),
        steps: progress.map(|p| p.steps),
        step_kind: progress.map(|p| p.kind.as_str()),
        at: now_ms(),
    }
}

pub(crate) fn send_install_progress(app: &tauri::AppHandle, payload: AcpInstallProgress) {
    // Record first, or a screen asking right after the event reads a stale value.
    if let Some(state) = app.try_state::<AcpInstallProgressState>()
        && let Ok(mut last) = state.last.lock()
    {
        last.insert(payload.runtime_id.clone(), payload.clone());
    }
    if let Some(jobs) = app.try_state::<acp::install::setup::jobs::SetupJobs>() {
        jobs.note_progress(&payload);
    }
    let _ = app.emit(ACP_INSTALL_PROGRESS_EVENT, payload);
}

/// The screen asks once on remount so a completion is not missed.
#[tauri::command]
pub(crate) fn acp_install_progress(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Option<AcpInstallProgress> {
    let state = app.try_state::<AcpInstallProgressState>()?;
    let last = state.last.lock().ok()?;
    last.get(&runtime_id).cloned()
}

/// Otherwise a stale "installed" resurfaces after a re-check; the screen clears its state too.
fn forget_install_progress(app: &tauri::AppHandle, runtime_id: &str) {
    if let Some(state) = app.try_state::<AcpInstallProgressState>()
        && let Ok(mut last) = state.last.lock()
    {
        last.remove(runtime_id);
    }
}

/// `None` means an unlisted platform.
#[tauri::command]
pub(crate) fn acp_node_plan() -> Option<String> {
    acp::install::node::managed_node_plan()
}

/// Only on a click, after showing the source, inside `<app-data>/runtimes/node`, with a
/// pinned version and a verified hash.
#[tauri::command(async)]
pub(crate) fn acp_install_node(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Vec<doctor::AcpCheck>, String> {
    crate::blocking::in_place_to_the_end(|| {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
        let reporter = |stage: &'static str, received: Option<u64>, total: Option<u64>| {
            emit_install_progress(&app, &runtime_id, "node", stage, received, total, None);
        };
        setup::run_doctor_node_install(&app, &runtime_id, &app_data, &reporter).map_err(
            |failure| {
                emit_install_progress(&app, &runtime_id, "node", "failed", None, None, None);
                failure.to_string()
            },
        )?;
        emit_install_progress(
            &app,
            &runtime_id,
            "node",
            "verifying-install",
            None,
            None,
            None,
        );
        let after = doctor_context(&app, &runtime_id)?;
        emit_install_progress(&app, &runtime_id, "node", "done", None, None, None);
        Ok(doctor::diagnose(&after.borrow()))
    })?
}

/// The screen shows the raw command before the press; `None` leaves only the guide link.
#[tauri::command]
pub(crate) fn acp_install_plan(app: tauri::AppHandle, runtime_id: String) -> Option<String> {
    let app_data = app.path().app_data_dir().ok()?;
    acp::install::cli::managed_install_command(&runtime_id, &app_data)
}

/// Only on a user press, after `acp_install_plan` showed the command, under `--prefix
/// <app-data>/managed-node`, pinned by `INSTALLABLE_CLI`; the result is
/// re-verified before claiming success.
#[tauri::command(async)]
pub(crate) fn acp_install_cli(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Vec<doctor::AcpCheck>, String> {
    crate::blocking::in_place_to_the_end(|| {
        let package = acp::install::cli::installable_package(&runtime_id)
            .ok_or_else(|| format!("not-installable:{runtime_id}"))?;
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;

        let (_, list_dir, read_text, login_ok) = acp::detection::login_probe::real_probe();
        let programs = AgentPrograms::here(Some(&app_data));
        let is_executable = |path: &std::path::Path| programs.count(path);
        let probe = acp::detection::command_lookup::FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: &login_ok,
        };
        let home = crate::home::home_folder();
        // The bundled npm is the fallback when the system has none.
        let managed_node_bin = acp::install::node::managed_node_bin_dir(&app_data);
        let dirs = acp::detection::command_lookup::candidate_bin_dirs(
            home.as_deref(),
            std::env::var_os("PATH").as_deref(),
            &probe,
            None,
            managed_node_bin.as_deref(),
        );
        // Never by name: a GUI app's PATH differs from the shell's.
        let npm = acp::detection::command_lookup::resolve_command("npm", &dirs, &probe)
            .ok_or_else(|| "npm-missing".to_string())?;
        acp::install::node::rely_on(&app_data, &npm);
        let child_path = std::env::join_paths(dirs.iter())
            .map_or_default(|joined| joined.to_string_lossy().to_string());

        let begun = AcpInstallProgress::at_stage(&runtime_id, "cli", "installing");
        send_install_progress(&app, begun.clone());

        let mut command = Command::new(&npm);
        crate::child_process::no_console::hide_console(&mut command);
        crate::child_process::working_dir::run_from_temp_dir(&mut command);
        command
            .args(acp::install::cli::managed_install_args(package, &app_data))
            .env("PATH", &child_path)
            .stdin(Stdio::null());
        // The tool's own lines are pushed as they come, never invented percentages.
        let line = |text: &str| {
            emit_install_progress(
                &app,
                &runtime_id,
                "cli",
                "installing",
                None,
                None,
                Some(text.to_string()),
            );
        };
        if let Err(failure) = setup::run_doctor_install(&app, begun, &app_data, command, &line) {
            emit_install_progress(&app, &runtime_id, "cli", "failed", None, None, None);
            return Err(failure.to_string());
        }

        // Report re-verifying, then the verified value.
        emit_install_progress(
            &app,
            &runtime_id,
            "cli",
            "verifying-install",
            None,
            None,
            None,
        );
        let after = doctor_context(&app, &runtime_id)?;
        emit_install_progress(&app, &runtime_id, "cli", "done", None, None, None);
        Ok(doctor::diagnose(&after.borrow()))
    })?
}

/// Fetches the pinned npx adapter into npx's cache before a session starts, so the session
/// launches from the cache. Asked only by the chat panel's session start, the moment that
/// downloaded before; never at app launch. The download runs on a thread the app owns: a panel
/// closed mid-download does not cancel it, and the next request joins it. Progress goes out
/// as `job: "adapter"` on the install progress event.
#[tauri::command]
pub(crate) async fn acp_prepare_adapter(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<AdapterReadiness, String> {
    // A waiter blocks until the download ends; on the blocking pool it cannot occupy the async
    // workers every other command runs on. Not `blocking::run_blocking`: the exit drain would
    // wait on a download that `terminate_all` is about to end anyway.
    tauri::async_runtime::spawn_blocking(move || prepare_adapter(&app, &runtime_id))
        .await
        .map_err(|err| format!("adapter-fetch-failed:{err}"))?
}

fn prepare_adapter(app: &tauri::AppHandle, runtime_id: &str) -> Result<AdapterReadiness, String> {
    let Some(fetches) = app.try_state::<AdapterFetches>() else {
        return Ok(AdapterReadiness::NotApplicable);
    };
    // Before the programs are looked for: a removal may be deleting the Node.js they would name.
    let _preparing = fetches
        .prepare(runtime_id)
        .ok_or("adapter-fetch-failed:the app is closing")?;
    let (_, list_dir, read_text, _) = acp::detection::login_probe::real_probe();
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
    let programs = AgentPrograms::here(Some(&app_data));
    let is_executable = |path: &std::path::Path| programs.count(path);
    let skip_login = |_: &str, _: &std::path::Path, _: &[&str], _: &str| None;
    let probe = acp::detection::command_lookup::FsProbe {
        is_executable: &is_executable,
        list_dir: &list_dir,
        read_text: &read_text,
        login_ok: &skip_login,
    };
    let home = crate::home::home_folder();
    // A launch that cannot resolve is the session start's to report, with the words it has.
    let Ok(launch) = acp::launch::resolve_launch(
        runtime_id,
        home.as_deref(),
        std::env::var_os("PATH").as_deref(),
        &probe,
        Some(&acp::install::cli::managed_cli_bin_dir(&app_data)),
        acp::install::node::managed_node_bin_dir(&app_data).as_deref(),
    ) else {
        return Ok(AdapterReadiness::NotApplicable);
    };
    let Some(entry) = acp::launch::npx_cache::npx_cache_entry_for_launch(&launch, home.as_deref())
    else {
        return Ok(AdapterReadiness::NotApplicable);
    };
    acp::install::node::rely_on(&app_data, &launch.program);
    let plan = adapter::FetchPlan {
        runtime_id: runtime_id.to_string(),
        launch: launch.clone(),
        entry,
        home: home.clone(),
        working_dir: app_data,
    };
    let reporter = app.clone();
    let recorder = fetches.inner().clone();
    fetches
        .ensure(
            runtime_id,
            || {
                adapter::CacheCheck::from_preflight(&acp::launch::npx_cache::preflight_npx_cache(
                    &launch,
                    home.as_deref(),
                ))
            },
            move || {
                let id = plan.runtime_id.as_str();
                emit_install_progress(&reporter, id, "adapter", "downloading", None, None, None);
                let on_spawn = |key| recorder.record_process(id, key);
                let outcome = adapter::run_fetch(&plan, &on_spawn, &|bytes| {
                    emit_install_progress(
                        &reporter,
                        id,
                        "adapter",
                        "downloading",
                        Some(bytes),
                        None,
                        None,
                    );
                });
                let stage = if outcome.is_ok() { "done" } else { "failed" };
                emit_install_progress(&reporter, id, "adapter", stage, None, None, None);
                outcome
            },
        )
        .map_err(|InstallError { reason, detail }| {
            let said = detail.unwrap_or_else(|| format!("{reason:?}"));
            // One line: the chat's Details quotes the code and what follows it.
            let lines: Vec<&str> = said.lines().take(2).collect();
            format!("adapter-fetch-failed:{}", lines.join(" · "))
        })
}

/// Returns facts per step; the screen writes the sentences.
#[tauri::command(async)]
pub(crate) fn acp_diagnose(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Vec<doctor::AcpCheck>, String> {
    crate::blocking::in_place(|| {
        // The screen clears its state at the same moment.
        forget_install_progress(&app, &runtime_id);
        let ctx = doctor_context(&app, &runtime_id)?;
        Ok(doctor::diagnose(&ctx.borrow()))
    })
}

/// Only `fixable` items arrive.
#[tauri::command]
pub(crate) async fn acp_repair(
    app: tauri::AppHandle,
    runtime_id: String,
    check_id: String,
) -> Result<Vec<doctor::AcpCheck>, String> {
    // Known before anything is asked of this computer, so a Cancel ends it from here on.
    let press = (check_id == "login")
        .then(|| agent_folder(&app, &runtime_id))
        .flatten()
        .map(|folder| SignInPress::now(&folder));
    // A sign-in waits on the person's browser for minutes; it must not hold an async worker.
    tauri::async_runtime::spawn_blocking(move || {
        repair_blocking(&app, &runtime_id, &check_id, press)
    })
    .await
    .map_err(|err| format!("repair-failed:{err}"))?
}

fn agent_folder(app: &tauri::AppHandle, runtime_id: &str) -> Option<PathBuf> {
    let app_data = app.path().app_data_dir().ok()?;
    acp::isolation::isolation_for(runtime_id).map(|spec| spec.dir(&app_data))
}

fn repair_blocking(
    app: &tauri::AppHandle,
    runtime_id: &str,
    check_id: &str,
    press: Option<SignInPress>,
) -> Result<Vec<doctor::AcpCheck>, String> {
    let ctx = doctor_context(app, runtime_id)?;
    // A download in flight looks broken on disk; deleting it would pull the files from under npm.
    if check_id == "npx-cache" && ctx.adapter_fetching {
        return Err("repair-failed:downloading".to_string());
    }
    doctor::repair(&ctx.borrow(), check_id, press)?;
    // Return the re-verified state, never a bare claim of success.
    let after = doctor_context(app, runtime_id)?;
    Ok(doctor::diagnose(&after.borrow()))
}

/// Returns the re-verified value, never a bare claim. As Remove, refused while the agent works, and
/// ends its idle conversations.
#[tauri::command(async)]
pub(crate) fn acp_reset_connection(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Vec<doctor::AcpCheck>, NotCleared> {
    crate::blocking::in_place(|| {
        let failed = |detail| Why::Failed { detail };
        let ctx = doctor_context(&app, &runtime_id).map_err(failed)?;
        let chats_ended = match acp::isolation::isolation_for(&runtime_id) {
            Some(spec) => {
                let ((), chats_ended) = once_nothing_runs(
                    Users::of(&app),
                    &runtime_id,
                    &spec.dir(&ctx.app_data_dir),
                    || {
                        doctor::reset_connection(
                            &ctx.borrow(),
                            acp::isolation::PASSWORD_DIALOG_TIME,
                        )
                    },
                )?;
                chats_ended
            }
            // Atlas made nothing for this agent, so nothing is deleted and nothing has to end.
            None => false,
        };
        let after = doctor_context(&app, &runtime_id).map_err(|detail| NotCleared {
            why: failed(detail),
            chats_ended,
        })?;
        Ok(doctor::diagnose(&after.borrow()))
    })
}

/// Owned values; `borrow()` converts them.
struct OwnedDoctorContext {
    runtime_id: String,
    home: Option<PathBuf>,
    app_data_dir: PathBuf,
    cli: Option<PathBuf>,
    launcher: Option<PathBuf>,
    path_env: String,
    isolated_logged_out: Option<bool>,
    terminal_logged_in: Option<bool>,
    shadow_present: Option<bool>,
    adapter_fetching: bool,
}

impl OwnedDoctorContext {
    fn borrow(&self) -> doctor::DoctorContext<'_> {
        doctor::DoctorContext {
            runtime_id: &self.runtime_id,
            home: self.home.as_deref(),
            app_data_dir: &self.app_data_dir,
            cli: self.cli.as_deref(),
            launcher: self.launcher.as_deref(),
            path_env: &self.path_env,
            isolated_logged_out: self.isolated_logged_out,
            terminal_logged_in: self.terminal_logged_in,
            shadow_present: self.shadow_present,
            adapter_fetching: self.adapter_fetching,
        }
    }
}

fn doctor_context(app: &tauri::AppHandle, runtime_id: &str) -> Result<OwnedDoctorContext, String> {
    let (_, list_dir, read_text, login_ok) = acp::detection::login_probe::real_probe();
    let app_data_for_paths = app.path().app_data_dir().ok();
    let programs = AgentPrograms::here(app_data_for_paths.as_deref());
    let is_executable = |path: &std::path::Path| programs.count(path);
    let probe = acp::detection::command_lookup::FsProbe {
        is_executable: &is_executable,
        list_dir: &list_dir,
        read_text: &read_text,
        login_ok: &login_ok,
    };
    let home = crate::home::home_folder();
    let path = std::env::var_os("PATH");
    let managed_bin = app_data_for_paths
        .as_deref()
        .map(acp::install::cli::managed_cli_bin_dir);
    let managed_node_bin = app_data_for_paths
        .as_deref()
        .and_then(acp::install::node::managed_node_bin_dir);
    let dirs = acp::detection::command_lookup::candidate_bin_dirs(
        home.as_deref(),
        path.as_deref(),
        &probe,
        managed_bin.as_deref(),
        managed_node_bin.as_deref(),
    );
    let path_env = std::env::join_paths(dirs.iter())
        .map_or_default(|joined| joined.to_string_lossy().to_string());

    let agent = acp::registry::registry_agent(runtime_id)
        .ok_or_else(|| format!("unknown-runtime:{runtime_id}"))?;
    let cli = agent
        .cli
        .as_deref()
        .and_then(|name| acp::detection::command_lookup::resolve_command(name, &dirs, &probe));
    let launcher = acp::launch::resolve_launch(
        runtime_id,
        home.as_deref(),
        path.as_deref(),
        &probe,
        managed_bin.as_deref(),
        managed_node_bin.as_deref(),
    )
    .ok()
    .map(|launch| launch.program);

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;

    let terminal_logged_in = cli.as_deref().and_then(|path| {
        let args = acp::detection::login_probe::LOGIN_PROBE
            .iter()
            .find(|(id, _)| *id == runtime_id)?
            .1;
        login_ok(runtime_id, path, args, &path_env)
    });
    let isolated = app_data_dir.join("agent-config").join(runtime_id);
    let isolated_logged_out = isolated_logged_out(
        runtime_id,
        cli.as_deref(),
        home.as_deref(),
        &app_data_dir,
        &path_env,
        terminal_logged_in,
    );
    let shadow_present = acp::isolation::shadow_credentials_present(&isolated);

    Ok(OwnedDoctorContext {
        runtime_id: runtime_id.to_string(),
        home,
        app_data_dir,
        cli,
        launcher,
        path_env,
        isolated_logged_out,
        terminal_logged_in,
        shadow_present,
        adapter_fetching: app
            .try_state::<AdapterFetches>()
            .is_some_and(|fetches| fetches.is_fetching(runtime_id)),
    })
}

/// Asks the app-owned folder a session uses. Only Claude Code answers for a folder; Codex's links
/// the terminal's login file, so it signs in as the terminal does. Before the first conversation the
/// folder holds no login yet, and the one a start would copy into it answers.
fn isolated_logged_out(
    runtime_id: &str,
    cli: Option<&std::path::Path>,
    home: Option<&std::path::Path>,
    app_data_dir: &std::path::Path,
    path_env: &str,
    terminal_logged_in: Option<bool>,
) -> Option<bool> {
    acp::isolation::isolation_for(runtime_id)?;
    if runtime_id != "claude-acp" {
        return terminal_logged_in.map(|signed_in| !signed_in);
    }
    let folder = acp::isolation::ClaudeFolder {
        cli: cli?,
        app_data_dir,
        path_env,
    };
    if acp::isolation::holds_app_login(runtime_id, app_data_dir) {
        return folder.signed_in().map(|signed_in| !signed_in);
    }
    folder
        .current_login(home, || terminal_logged_in)
        .map(|login| login == acp::isolation::CurrentLogin::SignedOut)
}

#[cfg(test)]
mod acp_install_progress_tests {
    use super::*;

    // `rename_all = "camelCase"` is the contract: the screen
    // (`src/features/acp-doctor/model/acp-doctor.ts`) filters by `payload.runtimeId`, and a
    // wrong key discards every event silently.
    #[test]
    fn progress_payload_uses_the_keys_the_screen_reads() {
        let json = serde_json::to_value(AcpInstallProgress {
            runtime_id: "claude-acp".to_string(),
            job: "node",
            stage: "downloading",
            received: Some(26_043_779),
            total: Some(52_087_559),
            note: None,
            step: None,
            steps: None,
            step_kind: None,
            at: 1_787_000_000_000,
        })
        .expect("progress payload should serialize");

        let object = json.as_object().expect("payload should be a JSON object");
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            vec![
                "at",
                "job",
                "note",
                "received",
                "runtimeId",
                "stage",
                "step",
                "stepKind",
                "steps",
                "total"
            ],
            "key differs from the one the UI reads, so progress would vanish"
        );
        assert_eq!(object["runtimeId"], "claude-acp");
        assert_eq!(object["received"], 26_043_779u64);
        // Unknown is null, not absent; the screen decides on percentages from it.
        assert!(object["note"].is_null());
    }

    /// The screens subscribe by this name in TypeScript; a renamed constant would leave them
    /// listening to nothing, with no error on either side.
    #[test]
    fn progress_event_name_matches_the_listener() {
        let listen = format!("listen<AcpInstallProgress>('{ACP_INSTALL_PROGRESS_EVENT}'");
        assert!(
            include_str!("../../../src/features/acp-doctor/model/acp-doctor.ts").contains(&listen),
            "the doctor listens for {ACP_INSTALL_PROGRESS_EVENT}"
        );
        let listen = format!("listen<AdapterFetchProgress>('{ACP_INSTALL_PROGRESS_EVENT}'");
        assert!(
            include_str!("../../../src/shared/lib/agent-chat/tauri-acp.ts").contains(&listen),
            "the chat listens for {ACP_INSTALL_PROGRESS_EVENT}"
        );
    }
}
