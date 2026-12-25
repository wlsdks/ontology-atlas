#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
pub(crate) mod agent_process;
mod ending;
pub(crate) mod fix_scope;
pub(crate) mod permission_verdict;
mod registry;
mod requests;
mod runtime_removal;
mod send;
pub(crate) mod shell_lookup;
mod stream;
#[cfg(test)]
mod tests;

pub(crate) use ending::{PageGone, page_gone, terminate_all_acp_sessions};
pub(crate) use registry::{AcpSessions, HostedAgent};
pub(crate) use runtime_removal::BusyChat;
pub(crate) use stream::AcpStreamEvent;

use crate::acp;
use crate::acp::launch::codex_config::{self, VaultServer};
use crate::vault::{GrantedVault, vault_root_rejection};
use crate::{connectors, git};
#[cfg(test)]
use machine_calls::process_key::ProcessKey;
use permission_verdict::{
    command_reads_inside_project, permission_verdict_for_session, verdict_wire_name,
};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use stream::{AcpStream, DEAD_SESSION_WINDOW, LineWatch, spawn_acp_line_pump};
use tauri::{Manager, State};

/// How long a line waits for its agent to read it: as long as the screen waits for an answer
/// (`CALL_TIMEOUT_MS` in `acp-client.ts`), so its "not responding" message stays true.
const SEND_DEADLINE: Duration = Duration::from_secs(45);

/// The page that asked for the session reloaded or closed while it started.
const PAGE_GONE: &str = "page-gone";

/// A counter, not the pid, which the OS reuses.
static ACP_SESSION_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn adapter_command(
    program: &Path,
    args: &[String],
    launch_dir: &Path,
    vault_root: &Path,
) -> Command {
    debug_assert!(!launch_dir.starts_with(vault_root));
    let mut command = Command::new(program);
    crate::child_process::no_console::hide_console(&mut command);
    command
        .args(args)
        .current_dir(launch_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[tauri::command(async)]
pub(crate) fn acp_start(
    webview: tauri::Webview,
    sessions: State<'_, AcpSessions>,
    runtime_id: String,
    cwd: String,
    fix_id: Option<String>,
    vault_server_asks: bool,
    on_event: AcpStream,
) -> Result<String, String> {
    crate::blocking::in_place(|| {
        let app = webview.app_handle();
        // Read before the slow work below, so a reload during it is seen at registration.
        let page = sessions.page_of(webview.label());
        let (root, fix) = match fix_id {
            None => {
                let root =
                    GrantedVault::named(&cwd).map_err(|err| format!("cwd-unreadable:{err}"))?;
                if let Some(reason) = vault_root_rejection(&root) {
                    return Err(format!("vault-root-rejected:{reason}"));
                }
                (root.into_path(), None)
            }
            Some(fix_id) => {
                let (folder, fix) = fix_scope::begin(app, &runtime_id, fix_id, &cwd)?;
                (folder, Some(fix))
            }
        };
        let _start = sessions.begin_start(&runtime_id, root.clone());

        let (_, list_dir, read_text, login_ok) = acp::detection::login_probe::real_probe();
        let app_data_for_paths = app.path().app_data_dir().ok();
        let programs = acp::install::answers::AgentPrograms::here(app_data_for_paths.as_deref());
        let is_executable = |path: &std::path::Path| programs.count(path);
        let probe = acp::detection::command_lookup::FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: &login_ok,
        };
        let home = crate::home::home_folder();
        // Include app installs, or the screen keeps asking for installation.
        let managed_bin = app_data_for_paths
            .as_deref()
            .map(acp::install::cli::managed_cli_bin_dir);
        // Include the app's Node for the same reason.
        let managed_node_bin = app_data_for_paths
            .as_deref()
            .and_then(acp::install::node::managed_node_bin_dir);
        let mut launch = acp::launch::resolve_launch(
            &runtime_id,
            home.as_deref(),
            std::env::var_os("PATH").as_deref(),
            &probe,
            managed_bin.as_deref(),
            managed_node_bin.as_deref(),
        )?;
        // A Git that does not answer must not let in a program the repository itself brings.
        let repo_root = git::find_repo_root(&root).unwrap_or_else(|_| {
            let mut above = root.ancestors();
            above
                .find(|folder| folder.join(".git").exists())
                .map(Path::to_path_buf)
        });
        launch.path_env = acp::detection::search_path::path_without_vault_node_modules_bin(
            &launch.path_env,
            &root,
            repo_root.as_deref(),
        );

        // Heal a half-downloaded npx entry just before launch (see `acp/npx_cache.rs`), never one
        // the app's own adapter fetch is still writing: that entry is unfinished, not broken.
        let fetching = app
            .try_state::<acp::install::adapter::AdapterFetches>()
            .is_some_and(|fetches| fetches.is_fetching(&runtime_id));
        let npx_preflight = if fetching {
            acp::launch::npx_cache::NpxCachePreflight::CacheUnknown
        } else {
            acp::launch::npx_cache::preflight_npx_cache(&launch, home.as_deref())
        };

        // Never inherit the user's global settings: pre-allowed entries bypass the gate.
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
        // No start without a verified app-owned boundary.
        let (isolation_env, isolation_dir) =
            acp::isolation::prepare_runtime_isolation(&runtime_id, &app_data, home.as_deref())?;
        if runtime_id == "claude-acp" {
            let dirs = acp::detection::command_lookup::candidate_bin_dirs(
                home.as_deref(),
                std::env::var_os("PATH").as_deref(),
                &probe,
                managed_bin.as_deref(),
                managed_node_bin.as_deref(),
            );
            if let Some(cli) =
                acp::detection::command_lookup::resolve_command("claude", &dirs, &probe)
            {
                acp::isolation::ClaudeFolder {
                    cli: &cli,
                    app_data_dir: &app_data,
                    path_env: &launch.path_env,
                }
                .may_start()?;
            }
        }

        let spawned = matches!(
            npx_preflight,
            acp::launch::npx_cache::NpxCachePreflight::CacheReady
        )
        .then(|| {
            acp::launch::npx_cache::launch_from_npx_cache(&launch, home.as_deref(), &is_executable)
        })
        .flatten();
        log::info!(
            "acp start {runtime_id}: {}",
            if spawned.is_some() {
                "cached adapter bin"
            } else {
                "resolved launcher"
            }
        );
        let spawned = spawned.unwrap_or_else(|| launch.clone());
        let mut command = adapter_command(&spawned.program, &spawned.args, &app_data, &root);
        acp::launch::runtime_environment::apply_runtime_environment(
            &mut command,
            &runtime_id,
            &spawned.path_env,
        );
        command.env(isolation_env, isolation_dir);
        let fix_agent = fix.as_ref().and_then(|fix| fix.agent.as_ref());
        let mut told = fix_agent.map_or_else(Vec::new, |start| start.env.clone());
        if runtime_id == "codex-acp" {
            let server = if vault_server_asks {
                VaultServer::Handed
            } else {
                VaultServer::NotHanded
            };
            codex_config::AtlasServers {
                handed: server,
                program: crate::agent_setup::program_for_agents(app).as_deref(),
                project_settings: &codex_config::project_settings(&root),
            }
            .add_to(&mut told);
        }
        command.envs(told);

        let (mut child, key) = acp::session::agent_process::start(&mut command)
            .map_err(|err| format!("spawn-failed:{err}"))?;
        let seq = ACP_SESSION_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let session_id = format!("acp-{seq}-{}", key.pid());

        let stdin = child.stdin.take().ok_or("stdin-unavailable")?;
        let stdout = child.stdout.take().ok_or("stdout-unavailable")?;
        let stderr = child.stderr.take().ok_or("stderr-unavailable")?;

        // Register before the exit thread starts, or a child that dies at once is removed
        // first and its reused pid could be killed at shutdown; and before the stdout pump, so
        // the agent's first request is noted.
        let session = registry::NewSession {
            runtime_id: runtime_id.clone(),
            key,
            page,
            vault_root: root,
            fix,
        };
        match sessions.insert_session(session_id.clone(), session, stdin) {
            Ok(registry::Registered::ForPage) => {}
            // The page that asked is gone and the session has no turn, so nothing needs it.
            Ok(registry::Registered::Orphaned) => {
                sessions.end_start(&session_id, child, key)?;
                return Err(PAGE_GONE.to_string());
            }
            Err(err) => {
                // Unregistered, nothing would ever end it.
                let _ = acp::session::agent_process::end_tree(&mut child, key);
                return Err(err);
            }
        }

        // The first stderr lines go to the exit log; silence is itself the clue.
        let early_stderr: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let started_at = Instant::now();
        spawn_acp_line_pump(
            on_event.clone(),
            stdout,
            |line| AcpStreamEvent::Message { line },
            LineWatch::Requests {
                app: app.clone(),
                session_id: session_id.clone(),
            },
        );
        spawn_acp_line_pump(
            on_event.clone(),
            stderr,
            |line| AcpStreamEvent::Stderr { line },
            LineWatch::<tauri::Wry>::EarlyLines(early_stderr.clone()),
        );

        // The exit thread ends what the agent left running, unregisters the session, or sends go to
        // a dead one, and announces the exit. Until all is ended a Stop or a quit still finds it.
        {
            let app = app.clone();
            let session_id = session_id.clone();
            let on_event = on_event.clone();
            std::thread::spawn(move || {
                let code = acp::session::agent_process::wait_tree(child, key)
                    .ok()
                    .and_then(|status| status.code());
                log::info!("acp session {session_id} exited with code {code:?}");
                let said = early_stderr.lock().map_or_default(|held| held.clone());
                for (index, line) in said.iter().enumerate() {
                    log::info!("acp session {session_id} said [{index}]: {line}");
                }
                if said.is_empty() && started_at.elapsed() < DEAD_SESSION_WINDOW {
                    log::info!(
                        "acp session {session_id} ended within {}s and printed nothing",
                        DEAD_SESSION_WINDOW.as_secs()
                    );
                }
                if let Some(state) = app.try_state::<AcpSessions>() {
                    let _ = state.remove(&session_id);
                }
                let _ = on_event.send(AcpStreamEvent::Exit { code });
            });
        }

        let first_run_message = match &npx_preflight {
            acp::launch::npx_cache::NpxCachePreflight::HealedBrokenEntry { reason } => {
                Some(format!("npx-first-run-download:healed:{reason}"))
            }
            acp::launch::npx_cache::NpxCachePreflight::FirstDownload => {
                Some("npx-first-run-download".to_string())
            }
            // Report the reason so the screen can explain the repeat failure.
            acp::launch::npx_cache::NpxCachePreflight::HealFailed { reason, error } => {
                Some(format!("npx-cache-heal-failed:{reason}:{error}"))
            }
            acp::launch::npx_cache::NpxCachePreflight::NotNpx
            | acp::launch::npx_cache::NpxCachePreflight::CacheUnknown
            | acp::launch::npx_cache::NpxCachePreflight::CacheReady => None,
        };
        let downloading = matches!(
            npx_preflight,
            acp::launch::npx_cache::NpxCachePreflight::FirstDownload
                | acp::launch::npx_cache::NpxCachePreflight::HealedBrokenEntry { .. }
        );
        if let Some(message) = first_run_message {
            let entry = downloading
                .then(|| {
                    acp::launch::npx_cache::npx_cache_entry_for_launch(&launch, home.as_deref())
                })
                .flatten();
            let package = acp::launch::npx_cache::npx_launch_package(&launch).map(str::to_string);
            let app = app.clone();
            let session_id = session_id.clone();
            std::thread::spawn(move || {
                let _ = on_event.send(AcpStreamEvent::Notice { message });
                let (Some(entry), Some(package)) = (entry, package) else {
                    return; // Only the healing failure; nothing to measure.
                };
                let started = std::time::Instant::now();
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(1000));
                    // Do not leave the thread forever.
                    if started.elapsed() > std::time::Duration::from_mins(20) {
                        break;
                    }
                    let alive = app
                        .try_state::<AcpSessions>()
                        .is_some_and(|sessions| sessions.contains(&session_id));
                    if !alive {
                        break;
                    }
                    if acp::launch::npx_cache::npx_entry_health(&entry, &package)
                        == acp::launch::npx_cache::NpxEntryHealth::Usable
                    {
                        let _ = on_event.send(AcpStreamEvent::Notice {
                            message: "npx-download-done".to_string(),
                        });
                        break;
                    }
                    let mb = acp::launch::npx_cache::dir_size_bytes(&entry) / (1024 * 1024);
                    let _ = on_event.send(AcpStreamEvent::Notice {
                        message: format!("npx-download-progress:{mb}"),
                    });
                }
            });
        }

        Ok(session_id)
    })
}

/// Off the main thread: for a fix session the answer reads the fix again from Git.
#[tauri::command(async)]
pub(crate) fn acp_permission_verdict(
    sessions: State<'_, AcpSessions>,
    starts: State<'_, crate::workarounds::fix_worktree::FixStarts>,
    session_id: String,
    file_path: Option<String>,
) -> String {
    crate::blocking::in_place(|| {
        let verdict =
            permission_verdict_for_session(&sessions, &starts, &session_id, file_path.as_deref());
        verdict_wire_name(verdict).to_string()
    })
}

/// `allow-inside-code-folder` when a shell command only reads inside the session's code folder or
/// vault (`shell_lookup`), else `ask`. `cwd` is where the adapter says it runs; without one it runs
/// in the vault, the session's working folder.
#[tauri::command]
pub(crate) fn acp_command_verdict(
    sessions: State<'_, AcpSessions>,
    session_id: String,
    command: String,
    cwd: Option<String>,
) -> String {
    use acp::session::permission_verdict::PermissionVerdict;
    let reads = command_reads_inside_project(&sessions, &session_id, &command, cwd.as_deref());
    verdict_wire_name(if reads {
        PermissionVerdict::AllowInsideCodeFolder
    } else {
        PermissionVerdict::Ask
    })
    .to_string()
}

/// How the screen starts the agent of fix session `session_id` so its commands run in the agent's
/// own sandbox (`fix_scope::agent_start`); none for any other session, or an agent Atlas does not
/// know how to start that way.
#[tauri::command]
pub(crate) fn acp_fix_agent_start(
    sessions: State<'_, AcpSessions>,
    session_id: String,
) -> Result<Option<fix_scope::FixAgentStart>, String> {
    Ok(sessions.fix_session(&session_id)?.and_then(|fix| fix.agent))
}

/// The newline is appended here, or the peer waits forever. Off the main thread: an agent that
/// stops reading holds this send for at most `SEND_DEADLINE`, never the window.
#[tauri::command]
pub(crate) async fn acp_send(
    sessions: State<'_, AcpSessions>,
    session_id: String,
    line: String,
) -> Result<(), String> {
    // Connector tokens become values only here; the resolved line then waits in this session's
    // queue, in memory, for at most `SEND_DEADLINE`. Ordinary lines pass after one substring
    // check, and a Keychain read may wait on a prompt.
    let line =
        crate::blocking::run_blocking(move || connectors::secrets::resolve_secret_refs(&line))
            .await?;
    sessions.send_line(&session_id, line, SEND_DEADLINE).await
}

#[tauri::command(async)]
pub(crate) fn acp_stop(sessions: State<'_, AcpSessions>, session_id: String) -> Result<(), String> {
    crate::blocking::in_place(|| {
        // Distinguishes a stop the screen asked for from the child exiting on its own after stdin closes.
        log::info!("acp session {session_id} stop requested by the screen");
        sessions.stop(&session_id, acp::session::agent_process::terminate_tree)
    })
}
