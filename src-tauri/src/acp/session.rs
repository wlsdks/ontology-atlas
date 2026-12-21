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
mod send;
pub(crate) mod shell_lookup;
mod stream;
#[cfg(test)]
mod tests;

pub(crate) use ending::terminate_all_acp_sessions;
pub(crate) use registry::AcpSessions;
pub(crate) use stream::AcpStreamEvent;

use crate::acp;
use crate::child_process::process_key::ProcessKey;
use crate::vault::scope::{canonical_root, vault_root_rejection};
use crate::{connectors, git};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use stream::{AcpStream, DEAD_SESSION_WINDOW, LineWatch, spawn_acp_line_pump};
use tauri::{AppHandle, Manager, State};

/// How long a line waits for its agent to read it: as long as the screen waits for an answer
/// (`CALL_TIMEOUT_MS` in `acp-client.ts`), so its "not responding" message stays true.
const SEND_DEADLINE: Duration = Duration::from_secs(45);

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
    app: AppHandle,
    webview: tauri::Webview,
    sessions: State<'_, AcpSessions>,
    runtime_id: String,
    cwd: String,
    fix_id: Option<String>,
    on_event: AcpStream,
) -> Result<String, String> {
    crate::blocking::in_place(|| {
        let (root, fix) = match fix_id {
            None => {
                let root = canonical_root(&cwd).map_err(|err| format!("cwd-unreadable:{err}"))?;
                if let Some(reason) = vault_root_rejection(&root) {
                    return Err(format!("vault-root-rejected:{reason}"));
                }
                (root, None)
            }
            Some(fix_id) => {
                let (folder, fix) = fix_scope::begin(&app, &runtime_id, fix_id, &cwd)?;
                (folder, Some(fix))
            }
        };

        let (is_executable, list_dir, read_text, login_ok) =
            acp::detection::login_probe::real_probe();
        let probe = acp::detection::command_lookup::FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: &login_ok,
        };
        let home = crate::home::home_folder();
        // Include app installs, or the screen keeps asking for installation.
        let app_data_for_paths = app.path().app_data_dir().ok();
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
        let repo_root = git::find_repo_root(&root).ok().flatten();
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
        // No start without a verified app-owned boundary. Shadow checks need the CLI's
        // absolute path because a GUI app's PATH differs from the shell's.
        let isolation_cli = acp::registry::registry_agent(&runtime_id)
            .and_then(|agent| agent.cli.as_deref())
            .and_then(|name| {
                let dirs = acp::detection::command_lookup::candidate_bin_dirs(
                    home.as_deref(),
                    std::env::var_os("PATH").as_deref(),
                    &probe,
                    managed_bin.as_deref(),
                    managed_node_bin.as_deref(),
                );
                acp::detection::command_lookup::resolve_command(name, &dirs, &probe)
            });
        let (isolation_env, isolation_dir) = acp::isolation::prepare_runtime_isolation(
            &runtime_id,
            &app_data,
            home.as_deref(),
            isolation_cli.as_deref(),
            &launch.path_env,
        )?;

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
        if let Some(start) = fix.as_ref().and_then(|fix| fix.agent.as_ref()) {
            command.envs(start.env.iter().map(|(name, value)| (name, value)));
        }

        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        let mut child = command
            .spawn()
            .map_err(|err| format!("spawn-failed:{err}"))?;
        let key = match ProcessKey::of_child(&child) {
            Ok(key) => key,
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("spawn-failed:{err}"));
            }
        };
        let seq = ACP_SESSION_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let session_id = format!("acp-{seq}-{}", key.pid());

        let stdin = child.stdin.take().ok_or("stdin-unavailable")?;
        let stdout = child.stdout.take().ok_or("stdout-unavailable")?;
        let stderr = child.stderr.take().ok_or("stderr-unavailable")?;

        // Register before the exit thread starts, or a child that dies at once is removed
        // first and its reused pid could be killed at shutdown; and before the stdout pump, so
        // the agent's first request is noted.
        let window = webview.label().to_string();
        if let Err(err) =
            sessions.insert_with_fix(session_id.clone(), key, window, root, fix, stdin)
        {
            // Unregistered, nothing would ever end it.
            let _ = acp::session::agent_process::terminate_tree(key);
            let _ = child.wait();
            return Err(err);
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
            LineWatch::EarlyLines(early_stderr.clone()),
        );

        // The exit thread announces termination and unregisters, or sends go to a dead session.
        {
            let app = app.clone();
            let session_id = session_id.clone();
            let on_event = on_event.clone();
            std::thread::spawn(move || {
                let code = child.wait().ok().and_then(|status| status.code());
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

/// Never reimplemented on the screen: the looser copy would win, and only Rust can
/// resolve links. The root is the one bound to the session at `acp_start`.
fn permission_verdict_for_session(
    sessions: &AcpSessions,
    starts: &crate::workarounds::fix_worktree::FixStarts,
    session_id: &str,
    file_path: Option<&str>,
) -> acp::session::permission_verdict::PermissionVerdict {
    use acp::session::permission_verdict::{
        PermissionVerdict, inside_code_folder, permission_verdict,
    };
    // A fix session's own rule replaces the vault's: inside the fix's folders or ask.
    match sessions.fix_session(session_id) {
        Ok(Some(fix)) => {
            return match fix.roots(starts) {
                Ok(roots) if fix_scope::inside_fix_roots(&roots, file_path) => {
                    PermissionVerdict::AllowInsideFixWorktree
                }
                _ => PermissionVerdict::Ask,
            };
        }
        Ok(None) => {}
        Err(_) => return PermissionVerdict::Ask,
    }
    let Ok(vault_root) = sessions.vault_root(session_id) else {
        return PermissionVerdict::Ask;
    };
    let verdict = permission_verdict(&vault_root, file_path);
    if verdict != PermissionVerdict::Ask {
        return verdict;
    }
    match connected_code_folder(&vault_root) {
        Some(source_root) if inside_code_folder(&source_root, file_path) => {
            PermissionVerdict::AllowInsideCodeFolder
        }
        _ => PermissionVerdict::Ask,
    }
}

/// The code folder of the vault's one project binding, after every check a Harness read relies
/// on (`authorized_source_root`); none when it binds more than one. Before any binding (a first map
/// is still being drawn) it is the granted project a `<project>/atlas` vault sits in.
fn connected_code_folder(vault_root: &Path) -> Option<PathBuf> {
    let projects = bound_projects(vault_root);
    match projects.as_slice() {
        [] => crate::vault_agent_tools::project_root(vault_root),
        [project] => {
            crate::harness_source::authorized_source_root(&vault_root.to_string_lossy(), project)
                .ok()
        }
        _ => None,
    }
}

/// The distinct project slugs `.ontology-atlas/project-sources.json` binds; empty when it is absent
/// or unreadable.
fn bound_projects(vault_root: &Path) -> Vec<String> {
    let Ok(text) = crate::gray_area::scope::read_text(
        vault_root,
        Path::new(".ontology-atlas/project-sources.json"),
    ) else {
        return Vec::new();
    };
    let Ok(data) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    let mut projects: Vec<String> = data
        .get("bindings")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|binding| Some(binding.get("projectSlug")?.as_str()?.to_string()))
        .collect();
    projects.sort_unstable();
    projects.dedup();
    projects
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

fn command_reads_inside_project(
    sessions: &AcpSessions,
    session_id: &str,
    command: &str,
    cwd: Option<&str>,
) -> bool {
    let Ok(vault_root) = sessions.vault_root(session_id) else {
        return false;
    };
    let code_root = connected_code_folder(&vault_root).unwrap_or_else(|| vault_root.clone());
    let base = cwd.map_or_else(|| vault_root.clone(), PathBuf::from);
    acp::session::shell_lookup::is_read_only_lookup(&code_root, &vault_root, &base, command)
}

/// The exact strings `tauri-acp.ts` declares as `AcpPermissionVerdict`.
fn verdict_wire_name(verdict: acp::session::permission_verdict::PermissionVerdict) -> &'static str {
    match verdict {
        acp::session::permission_verdict::PermissionVerdict::AllowInsideVault => {
            "allow-inside-vault"
        }
        acp::session::permission_verdict::PermissionVerdict::AllowInsideVaultHidden => {
            "allow-inside-vault-hidden"
        }
        acp::session::permission_verdict::PermissionVerdict::AllowInsideCodeFolder => {
            "allow-inside-code-folder"
        }
        acp::session::permission_verdict::PermissionVerdict::AllowInsideFixWorktree => {
            "allow-inside-fix-worktree"
        }
        acp::session::permission_verdict::PermissionVerdict::Ask => "ask",
    }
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
