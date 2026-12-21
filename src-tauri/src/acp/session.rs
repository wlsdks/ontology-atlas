#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
pub(crate) mod agent_process;
pub(crate) mod fix_scope;
pub(crate) mod permission_verdict;
pub(crate) mod shell_lookup;

use crate::acp;
use crate::child_process::process_key::ProcessKey;
use crate::vault::scope::{canonical_root, vault_root_rejection};
use crate::{connectors, git};
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};
use tokio::sync::{mpsc, oneshot};

/// How long a line waits for its agent to read it: as long as the screen waits for an answer
/// (`CALL_TIMEOUT_MS` in `acp-client.ts`), so its "not responding" message stays true.
const SEND_DEADLINE: Duration = Duration::from_secs(45);
/// `readAcpTrouble` files a code holding "timeout" under the screen's not-responding message.
const WRITE_TIMEOUT: &str = "write-timeout";
/// The writer thread ended before the line was written; only a panic while writing ends it early.
const WRITER_GONE: &str = "session-stdin-poisoned";
/// Lines one session holds while its agent reads an earlier one.
const QUEUED_LINES: usize = 16;
/// The system refused the session's writer thread, so its agent can be sent nothing.
const WRITER_NOT_STARTED: &str = "stdin-writer-failed";

/// Every remaining session ends at app shutdown.
#[derive(Default)]
pub(crate) struct AcpSessions(Mutex<std::collections::HashMap<String, Arc<AcpSessionHandle>>>);

struct AcpSessionHandle {
    key: ProcessKey,
    /// The label of the window whose page started the session; only that page holds its stream.
    window: String,
    exchange: Mutex<Exchange>,
    /// Normalized by `acp_start`; the screen cannot reselect it.
    vault_root: PathBuf,
    /// Set only for a session `acp_start` began for one fix; its folders are found again per question.
    fix: Option<fix_scope::FixSession>,
    /// To the session's writer thread, the only code that touches its stdin.
    lines: mpsc::Sender<QueuedLine>,
}

/// What the agent waits on from its window, and whether a page still holds the conversation.
#[derive(Default)]
struct Exchange {
    /// Requests the agent sent that no line written to it has answered yet.
    unanswered: HashSet<RequestId>,
    holder: Holder,
}

#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum Holder {
    #[default]
    Page,
    /// The page reloaded: no screen will answer the agent's next request.
    Orphaned,
}

/// A JSON-RPC request id as written: a number and a string never name the same request.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(untagged)]
enum RequestId {
    Number(serde_json::Number),
    Text(String),
}

/// The parts of a JSON-RPC message that say whether it asks or answers.
#[derive(Deserialize)]
struct Envelope {
    id: Option<RequestId>,
    method: Option<IgnoredAny>,
}

enum Message {
    Request(RequestId),
    Response(RequestId),
    Other,
}

impl Message {
    fn read(line: &str) -> Self {
        match serde_json::from_str::<Envelope>(line) {
            Ok(Envelope {
                id: Some(id),
                method: Some(_),
            }) => Self::Request(id),
            Ok(Envelope {
                id: Some(id),
                method: None,
            }) => Self::Response(id),
            _ => Self::Other,
        }
    }
}

struct QueuedLine {
    line: String,
    written: oneshot::Sender<Result<(), String>>,
}

/// Writes a session's lines in the order they were queued; an agent that stops reading stalls
/// only this thread. It ends once the session's handle and every send holding a sender are gone.
fn spawn_stdin_writer<W: Write + Send + 'static>(
    pid: u32,
    mut stdin: W,
    mut lines: mpsc::Receiver<QueuedLine>,
) -> Result<(), String> {
    let writer = move || {
        while let Some(QueuedLine { line, written }) = lines.blocking_recv() {
            // Its sender was already told it failed; written now, the agent would still act on it.
            if written.is_closed() {
                continue;
            }
            let result = stdin
                .write_all(line.as_bytes())
                .and_then(|()| stdin.write_all(b"\n"))
                .and_then(|()| stdin.flush())
                .map_err(|err| format!("write-failed:{err}"));
            let _ = written.send(result);
        }
    };
    std::thread::Builder::new()
        .name(format!("acp-stdin-{pid}"))
        .spawn(writer)
        .map(drop)
        .map_err(|err| format!("{WRITER_NOT_STARTED}:{err}"))
}

impl AcpSessions {
    #[cfg(test)]
    fn insert<W: Write + Send + 'static>(
        &self,
        session_id: String,
        pid: u32,
        vault_root: PathBuf,
        stdin: W,
    ) -> Result<(), String> {
        self.insert_with_fix(
            session_id,
            ProcessKey::fixture(pid),
            "main".to_string(),
            vault_root,
            None,
            stdin,
        )
    }

    pub(crate) fn insert_with_fix<W: Write + Send + 'static>(
        &self,
        session_id: String,
        key: ProcessKey,
        window: String,
        vault_root: PathBuf,
        fix: Option<fix_scope::FixSession>,
        stdin: W,
    ) -> Result<(), String> {
        let (lines, queued) = mpsc::channel(QUEUED_LINES);
        spawn_stdin_writer(key.pid(), stdin, queued)?;
        self.0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .insert(
                session_id,
                Arc::new(AcpSessionHandle {
                    key,
                    window,
                    exchange: Mutex::default(),
                    vault_root,
                    fix,
                    lines,
                }),
            );
        Ok(())
    }

    fn vault_root(&self, session_id: &str) -> Result<PathBuf, String> {
        let map = self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?;
        map.get(session_id)
            .map(|handle| handle.vault_root.clone())
            .ok_or_else(|| "session-not-found".to_string())
    }

    /// The fix a session was started for; `Ok(None)` for every other session.
    pub(crate) fn fix_session(
        &self,
        session_id: &str,
    ) -> Result<Option<fix_scope::FixSession>, String> {
        let map = self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?;
        map.get(session_id)
            .map(|handle| handle.fix.clone())
            .ok_or_else(|| "session-not-found".to_string())
    }

    /// Marks every session started for `fix_id` ended, so none keeps a folder even if a new fix is
    /// started later under the same name, and answers each one's id and process. The sessions
    /// stay registered until they are proven stopped.
    fn mark_fix_ended(&self, fix_id: &str) -> Result<Vec<(String, ProcessKey)>, String> {
        let map = self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?;
        Ok(map
            .iter()
            .filter_map(|(id, handle)| {
                let fix = handle.fix.as_ref().filter(|fix| fix.fix_id == fix_id)?;
                fix.ended.store(true, std::sync::atomic::Ordering::Relaxed);
                Some((id.clone(), handle.key))
            })
            .collect())
    }

    /// Ends every conversation started for `fix_id`, its agent's whole process group with it, and
    /// waits until they are gone: a job the agent left running in the background must not change
    /// the fix's files while Atlas commits, reads or deletes them. A conversation the person goes
    /// on with starts again.
    pub(crate) fn end_fix(&self, fix_id: &str) -> Result<(), String> {
        self.end_fix_with(fix_id, acp::session::agent_process::terminate_tree)
    }

    fn end_fix_with(
        &self,
        fix_id: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let ending = self.mark_fix_ended(fix_id)?;
        self.end_each(ending, terminate)
    }

    /// Stops every listed session, whether or not one fails, and forgets only those that stopped:
    /// a failed one stays, so a retry and the quit drain still reach it. Answers the first failure.
    fn end_each(
        &self,
        ending: Vec<(String, ProcessKey)>,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut first_failure = None;
        for (session_id, key) in ending {
            match terminate(key) {
                Ok(()) => self.forget_stopped(&session_id, key)?,
                Err(err) => {
                    first_failure.get_or_insert(err);
                }
            }
        }
        first_failure.map_or(Ok(()), Err)
    }

    /// The page of `window` is reloading, so its conversations have no screen. Each session of the
    /// window, a fix's included, is marked orphaned; one that waits on an answer is ended now, and
    /// one still working is ended when it next asks (`agent_said`).
    pub(crate) fn end_window(&self, window: &str) -> Result<(), String> {
        self.end_window_with(window, acp::session::agent_process::terminate_tree)
    }

    fn end_window_with(
        &self,
        window: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let waiting = {
            let map = self
                .0
                .lock()
                .map_err(|_| "session-registry-poisoned".to_string())?;
            map.iter()
                .filter(|(_, handle)| handle.window == window)
                .filter_map(|(id, handle)| {
                    let mut exchange = handle.exchange();
                    exchange.holder = Holder::Orphaned;
                    (!exchange.unanswered.is_empty()).then(|| (id.clone(), handle.key))
                })
                .collect()
        };
        self.end_each(waiting, terminate)
    }

    /// The window `window` closed: no page returns under its label, so every session it started
    /// ends now, waiting or working.
    pub(crate) fn close_window(&self, window: &str) -> Result<(), String> {
        self.close_window_with(window, acp::session::agent_process::terminate_tree)
    }

    fn close_window_with(
        &self,
        window: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let closing = self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .iter()
            .filter(|(_, handle)| handle.window == window)
            .map(|(id, handle)| (id.clone(), handle.key))
            .collect();
        self.end_each(closing, terminate)
    }

    /// Notes a request in a line the agent wrote, before the page can see and answer it; a request
    /// from an orphaned session ends that session instead, since no screen will answer it.
    fn agent_said(
        &self,
        session_id: &str,
        line: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let Message::Request(id) = Message::read(line) else {
            return Ok(());
        };
        let Some(handle) = self.handle(session_id)? else {
            return Ok(());
        };
        let holder = {
            let mut exchange = handle.exchange();
            exchange.unanswered.insert(id);
            exchange.holder
        };
        match holder {
            Holder::Page => Ok(()),
            Holder::Orphaned => {
                self.end_each(vec![(session_id.to_string(), handle.key)], terminate)
            }
        }
    }

    /// A line written to the agent that answers one of its requests closes that request.
    fn screen_answered(&self, session_id: &str, id: &RequestId) -> Result<(), String> {
        if let Some(handle) = self.handle(session_id)? {
            handle.exchange().unanswered.remove(id);
        }
        Ok(())
    }

    fn handle(&self, session_id: &str) -> Result<Option<Arc<AcpSessionHandle>>, String> {
        Ok(self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .get(session_id)
            .cloned())
    }

    /// Queues the line behind the session's earlier ones and waits until it is written, or
    /// answers `write-timeout` once `deadline` passes, whether the line waited or was being written.
    async fn send_line(
        &self,
        session_id: &str,
        line: String,
        deadline: Duration,
    ) -> Result<(), String> {
        let answers = match Message::read(&line) {
            Message::Response(id) => Some(id),
            Message::Request(_) | Message::Other => None,
        };
        // The registry lock is let go before the wait, so a stalled agent cannot stop other
        // sessions, exit cleanup or the shutdown drain.
        let lines = {
            let map = self
                .0
                .lock()
                .map_err(|_| "session-registry-poisoned".to_string())?;
            map.get(session_id)
                .ok_or("session-not-found")?
                .lines
                .clone()
        };
        let (written, outcome) = oneshot::channel();
        let delivery = async move {
            lines
                .send(QueuedLine { line, written })
                .await
                .map_err(|_| WRITER_GONE.to_string())?;
            outcome.await.map_err(|_| WRITER_GONE.to_string())?
        };
        tokio::time::timeout(deadline, delivery)
            .await
            .map_err(|_| WRITE_TIMEOUT.to_string())??;
        match answers {
            Some(id) => self.screen_answered(session_id, &id),
            None => Ok(()),
        }
    }

    fn contains(&self, session_id: &str) -> bool {
        self.0.lock().is_ok_and(|map| map.contains_key(session_id))
    }

    /// Ends the session's process group, then forgets it; a stop that fails keeps the handle, so
    /// Stop pressed again tries again and the quit drain still reaches the agent.
    fn stop(
        &self,
        session_id: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let Some(key) = self.key(session_id)? else {
            return Ok(());
        };
        terminate(key)?;
        self.forget_stopped(session_id, key)
    }

    fn key(&self, session_id: &str) -> Result<Option<ProcessKey>, String> {
        Ok(self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .get(session_id)
            .map(|handle| handle.key))
    }

    /// Removes the session if it is still the process that stopped.
    fn forget_stopped(&self, session_id: &str, key: ProcessKey) -> Result<(), String> {
        let mut map = self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?;
        if map.get(session_id).is_some_and(|handle| handle.key == key) {
            map.remove(session_id);
        }
        Ok(())
    }

    fn remove(&self, session_id: &str) -> Result<(), String> {
        self.0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .remove(session_id);
        Ok(())
    }

    /// Each running session's process and the folder it works in, for Work status.
    pub(crate) fn session_roots(&self) -> Vec<(ProcessKey, PathBuf)> {
        self.0.lock().map_or_default(|map| {
            map.values()
                .map(|handle| (handle.key, handle.vault_root.clone()))
                .collect()
        })
    }

    fn drain_keys(&self) -> Result<Vec<ProcessKey>, String> {
        Ok(self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .drain()
            .map(|(_, handle)| handle.key)
            .collect())
    }
}

impl AcpSessionHandle {
    /// A panic while the lock was held leaves a set and a holder, both still whole.
    fn exchange(&self) -> std::sync::MutexGuard<'_, Exchange> {
        self.exchange.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// A counter, not the pid, which the OS reuses.
static ACP_SESSION_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

/// A channel fetches payloads of 8 KB or more; `app.emit` evaluates them as script.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum AcpStreamEvent {
    Message { line: String },
    Stderr { line: String },
    Notice { message: String },
    Exit { code: Option<i32> },
}

type AcpStream = tauri::ipc::Channel<AcpStreamEvent>;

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

const DEAD_SESSION_WINDOW: Duration = Duration::from_secs(10);
const DEAD_SESSION_LOG_LINES: usize = 3;
const DEAD_SESSION_LOG_CHARS: usize = 200;

/// Bounds a child's stderr in a log people paste into issues (three lines, 200 chars); it does not redact.
fn clip_for_log(line: &str) -> String {
    let trimmed = line.trim();
    if trimmed.chars().count() <= DEAD_SESSION_LOG_CHARS {
        return trimmed.to_string();
    }
    let kept: String = trimmed.chars().take(DEAD_SESSION_LOG_CHARS).collect();
    format!("{kept}…")
}

/// What a pump reads in each line besides passing it to the page.
enum LineWatch {
    /// The agent's stdout: each request is noted before the page sees it (`agent_said`).
    Requests { app: AppHandle, session_id: String },
    /// A child that dies at once leaves nothing else to quote.
    EarlyLines(Arc<Mutex<Vec<String>>>),
}

impl LineWatch {
    fn read(&self, line: &str) {
        match self {
            Self::Requests { app, session_id } => {
                let Some(sessions) = app.try_state::<AcpSessions>() else {
                    return;
                };
                if let Err(err) = sessions.agent_said(
                    session_id,
                    line,
                    acp::session::agent_process::terminate_tree,
                ) {
                    log::warn!(
                        "acp session {session_id} asked with no screen and kept running: {err}"
                    );
                }
            }
            Self::EarlyLines(sink) => {
                if let Ok(mut held) = sink.lock()
                    && held.len() < DEAD_SESSION_LOG_LINES
                {
                    held.push(clip_for_log(line));
                }
            }
        }
    }
}

fn spawn_acp_line_pump<R: std::io::Read + Send + 'static>(
    on_event: AcpStream,
    stream: R,
    event: fn(String) -> AcpStreamEvent,
    watch: LineWatch,
) {
    std::thread::spawn(move || {
        let mut reader = std::io::BufReader::new(stream);
        loop {
            match acp::session::agent_process::read_bounded_line(
                &mut reader,
                acp::session::agent_process::MAX_LINE_BYTES,
            ) {
                Ok(Some(bytes)) => {
                    let line = acp_line_text(bytes);
                    watch.read(&line);
                    let _ = on_event.send(event(line));
                }
                Ok(None) => break,
                Err(err) => {
                    let _ = on_event.send(AcpStreamEvent::Notice {
                        message: format!("dropped-line:{err}"),
                    });
                    if err.kind() != std::io::ErrorKind::InvalidData {
                        break;
                    }
                }
            }
        }
    });
}

fn acp_line_text(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes)
        .unwrap_or_else(|invalid| String::from_utf8_lossy(invalid.as_bytes()).into_owned())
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

/// The newline is appended here, or the peer waits forever. Off the main thread: an agent that
/// stops reading holds this send for at most `SEND_DEADLINE`, never the window.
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

/// Otherwise closing the window leaves adapters and grandchildren running.
pub(crate) fn terminate_all_acp_sessions(app: &AppHandle) {
    log::info!("acp sessions ending because the app is shutting down");
    let Some(state) = app.try_state::<AcpSessions>() else {
        return;
    };
    let Ok(keys) = state.drain_keys() else {
        return;
    };
    for key in keys {
        let _ = acp::session::agent_process::terminate_tree(key);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_adapter_launches_from_app_data_not_the_vault() {
        use std::path::{Path, PathBuf};
        let app_data = PathBuf::from("/private/tmp/atlas-app-support");
        let vault = PathBuf::from("/private/tmp/atlas-vault");
        let command = super::adapter_command(Path::new("/bin/echo"), &[], &app_data, &vault);
        assert_eq!(command.get_current_dir(), Some(app_data.as_path()));
        assert!(!command.get_current_dir().unwrap().starts_with(&vault));
    }

    #[test]
    fn an_agent_line_keeps_its_buffer_and_repairs_only_broken_utf8() {
        let bytes = b"{\"jsonrpc\":\"2.0\"}".to_vec();
        let buffer = bytes.as_ptr();
        let line = super::acp_line_text(bytes);
        assert_eq!(line, "{\"jsonrpc\":\"2.0\"}");
        assert_eq!(line.as_ptr(), buffer, "a valid line must not be copied");
        assert_eq!(super::acp_line_text(vec![b'a', 0xff, b'b']), "a\u{fffd}b");
    }

    #[test]
    fn an_agent_event_names_its_kind_for_the_screen() {
        let json = |event: &super::AcpStreamEvent| serde_json::to_value(event).unwrap();
        assert_eq!(
            json(&super::AcpStreamEvent::Message { line: "{}".into() }),
            serde_json::json!({ "kind": "message", "line": "{}" })
        );
        assert_eq!(
            json(&super::AcpStreamEvent::Exit { code: Some(1) }),
            serde_json::json!({ "kind": "exit", "code": 1 })
        );
        assert_eq!(
            json(&super::AcpStreamEvent::Notice {
                message: "npx-download-done".into()
            }),
            serde_json::json!({ "kind": "notice", "message": "npx-download-done" })
        );
    }

    #[test]
    fn a_logged_line_is_trimmed_and_capped() {
        assert_eq!(
            super::clip_for_log("  npx: command not found  "),
            "npx: command not found"
        );
        let long = "x".repeat(super::DEAD_SESSION_LOG_CHARS + 50);
        let clipped = super::clip_for_log(&long);
        assert_eq!(clipped.chars().count(), super::DEAD_SESSION_LOG_CHARS + 1);
        assert!(clipped.ends_with('…'));
    }

    use super::*;

    struct ControlledWriter {
        gate: Option<(
            std::sync::mpsc::SyncSender<()>,
            std::sync::mpsc::Receiver<()>,
        )>,
        bytes: Arc<Mutex<Vec<u8>>>,
    }

    impl ControlledWriter {
        fn blocked(
            entered: std::sync::mpsc::SyncSender<()>,
            release: std::sync::mpsc::Receiver<()>,
        ) -> Self {
            Self {
                gate: Some((entered, release)),
                bytes: Arc::new(Mutex::new(Vec::new())),
            }
        }

        fn recording() -> Self {
            Self {
                gate: None,
                bytes: Arc::new(Mutex::new(Vec::new())),
            }
        }
    }

    impl Write for ControlledWriter {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            if let Some((entered, release)) = self.gate.take() {
                entered
                    .send(())
                    .map_err(|_| std::io::Error::other("test-entered-channel-closed"))?;
                release
                    .recv()
                    .map_err(|_| std::io::Error::other("test-release-channel-closed"))?;
            }
            self.bytes
                .lock()
                .map_err(|_| std::io::Error::other("test-writer-poisoned"))?
                .extend_from_slice(buf);
            Ok(buf.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    /// Past this a send is taken never to return; no send here waits that long.
    const HANG_DETECTOR: Duration = Duration::from_secs(30);

    fn send(
        sessions: &AcpSessions,
        session_id: &str,
        line: &str,
        deadline: Duration,
    ) -> Result<(), String> {
        tauri::async_runtime::block_on(sessions.send_line(session_id, line.to_string(), deadline))
    }

    fn while_one_session_write_is_blocked<T, F>(action: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(Arc<AcpSessions>) -> T + Send + 'static,
    {
        let sessions = Arc::new(AcpSessions::default());
        let (entered_tx, entered_rx) = std::sync::mpsc::sync_channel(1);
        let (release_tx, release_rx) = std::sync::mpsc::sync_channel(1);
        sessions
            .insert(
                "blocked".to_string(),
                11,
                PathBuf::from("/vault-blocked"),
                ControlledWriter::blocked(entered_tx, release_rx),
            )
            .unwrap();
        sessions
            .insert(
                "other".to_string(),
                22,
                PathBuf::from("/vault-other"),
                ControlledWriter::recording(),
            )
            .unwrap();

        let blocked_sessions = Arc::clone(&sessions);
        let blocked =
            std::thread::spawn(move || send(&blocked_sessions, "blocked", "wait", HANG_DETECTOR));
        entered_rx
            .recv_timeout(HANG_DETECTOR)
            .map_err(|err| format!("blocked writer did not start: {err}"))?;

        let (started_tx, started_rx) = std::sync::mpsc::sync_channel(1);
        let (done_tx, done_rx) = std::sync::mpsc::sync_channel(1);
        let action_thread = std::thread::spawn(move || {
            let _ = started_tx.send(());
            let result = action(sessions);
            let _ = done_tx.send(result);
        });
        started_rx
            .recv_timeout(HANG_DETECTOR)
            .map_err(|err| format!("registry action did not start: {err}"))?;
        let outcome = done_rx
            .recv_timeout(Duration::from_millis(250))
            .map_err(|err| format!("registry action waited for blocked stdin: {err}"));

        let _ = release_tx.send(());
        blocked
            .join()
            .map_err(|_| "blocked send thread panicked".to_string())?
            .map_err(|err| format!("blocked send failed: {err}"))?;
        action_thread
            .join()
            .map_err(|_| "registry action thread panicked".to_string())?;
        outcome
    }

    /// Kills the stand-in agent however the test ends, so a send stuck on it cannot outlive it.
    #[cfg(unix)]
    struct StandInAgent(std::process::Child);

    #[cfg(unix)]
    impl Drop for StandInAgent {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_line_the_agent_never_reads_fails_at_its_deadline_instead_of_blocking() {
        let folder = crate::test_folder::TestFolder::new("acp-send-unread");
        let program = folder.join("agent");
        crate::test_program::write_stand_in(&program, "exec sleep 600");
        let mut agent = StandInAgent(
            std::process::Command::new(&program)
                .stdin(Stdio::piped())
                .spawn()
                .expect("the stand-in agent starts"),
        );
        let stdin = agent.0.stdin.take().expect("the agent's stdin");
        let sessions = Arc::new(AcpSessions::default());
        sessions
            .insert(
                "unread".to_string(),
                agent.0.id(),
                PathBuf::from("/vault-unread"),
                stdin,
            )
            .unwrap();
        // Past any pipe buffer (64 KiB on macOS), so only an agent that reads lets it through.
        let line = "x".repeat(1 << 20);

        let (sent_tx, sent_rx) = std::sync::mpsc::channel();
        let sending = Arc::clone(&sessions);
        std::thread::spawn(move || {
            let _ = sent_tx.send(send(&sending, "unread", &line, Duration::from_millis(100)));
        });
        let sent = sent_rx
            .recv_timeout(HANG_DETECTOR)
            .expect("a send to an agent that reads nothing must return");
        assert_eq!(sent, Err(WRITE_TIMEOUT.to_string()));
    }

    #[test]
    fn lines_are_written_in_order_and_one_whose_send_gave_up_is_never_written() {
        let sessions = Arc::new(AcpSessions::default());
        let (entered_tx, entered_rx) = std::sync::mpsc::sync_channel(1);
        let (release_tx, release_rx) = std::sync::mpsc::sync_channel(1);
        let writer = ControlledWriter::blocked(entered_tx, release_rx);
        let written = Arc::clone(&writer.bytes);
        sessions
            .insert("held".to_string(), 33, PathBuf::from("/vault-held"), writer)
            .unwrap();

        let first_sessions = Arc::clone(&sessions);
        let first =
            std::thread::spawn(move || send(&first_sessions, "held", "first", HANG_DETECTOR));
        entered_rx
            .recv_timeout(HANG_DETECTOR)
            .expect("the writer took the first line");
        assert_eq!(
            send(&sessions, "held", "given-up", Duration::from_millis(1)),
            Err(WRITE_TIMEOUT.to_string()),
            "a line queued behind a held write waits no longer than its deadline"
        );
        let last_sessions = Arc::clone(&sessions);
        let last = std::thread::spawn(move || send(&last_sessions, "held", "last", HANG_DETECTOR));
        release_tx.send(()).unwrap();

        assert_eq!(first.join().unwrap(), Ok(()));
        assert_eq!(last.join().unwrap(), Ok(()));
        assert_eq!(
            String::from_utf8(written.lock().unwrap().clone()).unwrap(),
            "first\nlast\n"
        );
    }

    struct BrokenPipe;

    impl Write for BrokenPipe {
        fn write(&mut self, _buf: &[u8]) -> std::io::Result<usize> {
            Err(std::io::ErrorKind::BrokenPipe.into())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn a_failed_write_and_an_unknown_session_answer_with_their_codes() {
        let sessions = AcpSessions::default();
        sessions
            .insert(
                "ended".to_string(),
                44,
                PathBuf::from("/vault-ended"),
                BrokenPipe,
            )
            .unwrap();
        let failed = send(&sessions, "ended", "late", HANG_DETECTOR).unwrap_err();
        assert!(failed.starts_with("write-failed:"), "{failed}");
        assert_eq!(
            send(&sessions, "invented", "line", HANG_DETECTOR),
            Err("session-not-found".to_string())
        );
    }

    #[test]
    fn blocked_send_in_one_session_does_not_block_another_session() {
        let result = while_one_session_write_is_blocked(|sessions| {
            send(&sessions, "other", "still-live", HANG_DETECTOR)
        })
        .expect("another session must not share the blocked stdin lock");
        assert_eq!(result, Ok(()));
    }

    #[test]
    fn blocked_send_does_not_block_stop_take() {
        let result = while_one_session_write_is_blocked(|sessions| sessions.key("blocked"))
            .expect("stop must be able to read the process and break the blocked pipe");
        assert_eq!(result, Ok(Some(ProcessKey::fixture(11))));
    }

    /// A stop that fails leaves the agent running, so its handle stays: Stop pressed again tries
    /// again instead of answering "stopped", and the quit drain still reaches it.
    #[test]
    fn a_failed_stop_keeps_the_running_agent_registered() {
        let sessions = AcpSessions::default();
        sessions
            .insert(
                "live".to_string(),
                61,
                PathBuf::from("/vault-live"),
                ControlledWriter::recording(),
            )
            .unwrap();
        let refused = |_: ProcessKey| Err("failed to signal process group 61".to_string());
        assert!(sessions.stop("live", refused).is_err());
        assert!(
            sessions.stop("live", refused).is_err(),
            "a second Stop said stopped"
        );
        assert!(sessions.contains("live"));
        assert_eq!(sessions.stop("live", |_| Ok(())), Ok(()));
        assert!(!sessions.contains("live"));
    }

    /// Discard or Commit stops every agent of the fix, one failure or not, and keeps each it could
    /// not stop, so a retry finds it and the worktree is never removed under it.
    #[test]
    fn ending_a_fix_signals_every_agent_and_keeps_the_ones_that_did_not_stop() {
        use acp::session::fix_scope::fixture::FixFixture;
        let fix = FixFixture::new();
        let sessions = AcpSessions::default();
        for (id, pid) in [("fix-a", 71), ("fix-b", 72)] {
            sessions
                .insert_with_fix(
                    id.to_string(),
                    ProcessKey::fixture(pid),
                    "main".to_string(),
                    fix.worktree.clone(),
                    Some(fix.session()),
                    ControlledWriter::recording(),
                )
                .unwrap();
        }
        let fix_id = sessions.fix_session("fix-a").unwrap().unwrap().fix_id;
        let signalled = std::sync::Mutex::new(Vec::new());
        let one_refuses = |key: ProcessKey| {
            signalled.lock().unwrap().push(key.pid());
            if key.pid() == 71 {
                Err("failed to signal process group 71".to_string())
            } else {
                Ok(())
            }
        };
        assert!(sessions.end_fix_with(&fix_id, one_refuses).is_err());
        let mut signalled_pids = signalled.lock().unwrap().clone();
        signalled_pids.sort_unstable();
        assert_eq!(signalled_pids, vec![71, 72], "a failure skipped the others");
        assert!(sessions.contains("fix-a"), "the live agent was forgotten");
        assert!(!sessions.contains("fix-b"));
        assert_eq!(sessions.end_fix_with(&fix_id, |_| Ok(())), Ok(()));
        assert!(!sessions.contains("fix-a"));
    }

    /// A reloaded page answers nothing more. Its agent that waits on an answer is ended at once;
    /// the one still working runs on until it next asks; another window's agent is untouched.
    #[test]
    fn a_reload_ends_the_waiting_agent_and_the_working_one_when_it_next_asks() {
        let sessions = AcpSessions::default();
        for (id, pid, window) in [
            ("waiting", 81, "main"),
            ("working", 82, "main"),
            ("elsewhere", 83, "second"),
        ] {
            sessions
                .insert_with_fix(
                    id.to_string(),
                    ProcessKey::fixture(pid),
                    window.to_string(),
                    PathBuf::from("/vault"),
                    None,
                    ControlledWriter::recording(),
                )
                .unwrap();
        }
        let ended = Mutex::new(Vec::new());
        let record = |key: ProcessKey| {
            ended.lock().unwrap().push(key.pid());
            Ok(())
        };
        let ask = |session: &str, id: &str| {
            sessions.agent_said(
                session,
                &format!(r#"{{"jsonrpc":"2.0","id":{id},"method":"session/request_permission","params":{{}}}}"#),
                record,
            )
        };

        ask("waiting", "0").unwrap();
        ask("working", r#""fs-1""#).unwrap();
        ask("elsewhere", "4").unwrap();
        assert_eq!(
            send(
                &sessions,
                "working",
                r#"{"jsonrpc":"2.0","id":"fs-1","result":null}"#,
                HANG_DETECTOR
            ),
            Ok(())
        );
        assert_eq!(
            send(
                &sessions,
                "waiting",
                r#"{"jsonrpc":"2.0","id":"0","result":null}"#,
                HANG_DETECTOR
            ),
            Ok(()),
            "a string id answers no numeric request"
        );
        sessions
            .agent_said(
                "working",
                r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#,
                record,
            )
            .unwrap();

        assert_eq!(sessions.end_window_with("main", record), Ok(()));
        assert_eq!(*ended.lock().unwrap(), vec![81]);
        assert!(!sessions.contains("waiting"));
        assert!(sessions.contains("working"), "a working agent was ended");
        assert!(sessions.contains("elsewhere"));

        ask("working", "2").unwrap();
        assert_eq!(*ended.lock().unwrap(), vec![81, 82]);
        assert!(!sessions.contains("working"));
        assert!(
            sessions.contains("elsewhere"),
            "another window's agent ended"
        );
    }

    /// A closed window has no page to come back, so each of its agents ends at once, waiting or
    /// working; another window's agent is untouched.
    #[test]
    fn closing_a_window_ends_its_waiting_and_working_agents_and_no_other() {
        let sessions = AcpSessions::default();
        for (id, pid, window) in [
            ("waiting", 91, "second"),
            ("working", 92, "second"),
            ("elsewhere", 93, "main"),
        ] {
            sessions
                .insert_with_fix(
                    id.to_string(),
                    ProcessKey::fixture(pid),
                    window.to_string(),
                    PathBuf::from("/vault"),
                    None,
                    ControlledWriter::recording(),
                )
                .unwrap();
        }
        let ended = Mutex::new(Vec::new());
        let record = |key: ProcessKey| {
            ended.lock().unwrap().push(key.pid());
            Ok(())
        };
        sessions
            .agent_said(
                "waiting",
                r#"{"jsonrpc":"2.0","id":0,"method":"fs/read_text_file","params":{}}"#,
                record,
            )
            .unwrap();

        assert_eq!(sessions.close_window_with("second", record), Ok(()));
        let mut pids = ended.lock().unwrap().clone();
        pids.sort_unstable();
        assert_eq!(pids, vec![91, 92]);
        assert!(!sessions.contains("waiting"));
        assert!(!sessions.contains("working"));
        assert!(
            sessions.contains("elsewhere"),
            "another window's agent ended"
        );
    }

    #[test]
    fn blocked_send_does_not_delay_child_exit_cleanup() {
        let result = while_one_session_write_is_blocked(|sessions| sessions.remove("blocked"))
            .expect("child exit cleanup must not wait for stdin");
        assert_eq!(result, Ok(()));
    }

    #[test]
    fn blocked_send_does_not_delay_shutdown_drain() {
        let result = while_one_session_write_is_blocked(|sessions| sessions.drain_keys())
            .expect("shutdown must collect processes without waiting for stdin");
        let mut pids: Vec<u32> = result.unwrap().into_iter().map(ProcessKey::pid).collect();
        pids.sort_unstable();
        assert_eq!(pids, vec![11, 22]);
    }

    #[test]
    fn every_verdict_reaches_the_screen_under_its_serialized_name() {
        use acp::session::permission_verdict::PermissionVerdict;
        for verdict in [
            PermissionVerdict::AllowInsideVault,
            PermissionVerdict::AllowInsideVaultHidden,
            PermissionVerdict::AllowInsideCodeFolder,
            PermissionVerdict::AllowInsideFixWorktree,
            PermissionVerdict::Ask,
        ] {
            assert_eq!(
                serde_json::to_value(verdict).unwrap(),
                serde_json::Value::from(verdict_wire_name(verdict))
            );
        }
    }

    #[test]
    fn permission_verdict_uses_the_registered_session_root_and_unknown_sessions_ask() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-acp-session-root");
        let vault = base.join("vault");
        let outside = base.join("outside.md");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(&outside, "outside").unwrap();

        let sessions = AcpSessions::default();
        sessions
            .insert(
                "bound-session".to_string(),
                33,
                crate::verbatim::canonicalize(&vault).unwrap(),
                ControlledWriter::recording(),
            )
            .unwrap();

        assert_eq!(
            permission_verdict_for_session(
                &sessions,
                &crate::workarounds::fix_worktree::FixStarts::default(),
                "bound-session",
                vault.join("inside.md").to_str()
            ),
            acp::session::permission_verdict::PermissionVerdict::AllowInsideVault
        );
        assert_eq!(
            permission_verdict_for_session(
                &sessions,
                &crate::workarounds::fix_worktree::FixStarts::default(),
                "bound-session",
                outside.to_str()
            ),
            acp::session::permission_verdict::PermissionVerdict::Ask
        );
        assert_eq!(
            permission_verdict_for_session(
                &sessions,
                &crate::workarounds::fix_worktree::FixStarts::default(),
                "caller-invented-session",
                outside.to_str()
            ),
            acp::session::permission_verdict::PermissionVerdict::Ask,
            "an unregistered session must not auto-allow any path"
        );
    }

    #[test]
    fn a_fix_session_allows_its_own_folder_and_asks_for_everything_else() {
        use acp::session::fix_scope::fixture::FixFixture;
        use acp::session::permission_verdict::PermissionVerdict;
        let fix = FixFixture::new();
        let sessions = AcpSessions::default();
        sessions
            .insert_with_fix(
                "fix-session".to_string(),
                ProcessKey::fixture(34),
                "main".to_string(),
                fix.worktree.clone(),
                Some(fix.session()),
                ControlledWriter::recording(),
            )
            .unwrap();
        let verdict = |path: &std::path::Path| {
            permission_verdict_for_session(&sessions, &fix.starts, "fix-session", path.to_str())
        };
        assert_eq!(
            verdict(&fix.worktree.join("app.ts")),
            PermissionVerdict::AllowInsideFixWorktree
        );
        // The check's worktree is the checking conversation's, not this one's.
        assert_eq!(verdict(&fix.base.join("app.ts")), PermissionVerdict::Ask);
        assert_eq!(
            verdict(&fix.checkout.join("app.ts")),
            PermissionVerdict::Ask
        );
        assert_eq!(verdict(&fix.elsewhere.join("a.md")), PermissionVerdict::Ask);
        // Discarded, the fix allows nothing more.
        fix.remove_worktree_with_git();
        assert_eq!(
            verdict(&fix.worktree.join("app.ts")),
            PermissionVerdict::Ask
        );
    }

    #[test]
    fn a_session_without_a_fix_never_gets_the_fix_verdict() {
        use acp::session::fix_scope::fixture::FixFixture;
        use acp::session::permission_verdict::PermissionVerdict;
        let fix = FixFixture::new();
        let sessions = AcpSessions::default();
        sessions
            .insert(
                "vault-session".to_string(),
                35,
                fix.elsewhere.clone(),
                ControlledWriter::recording(),
            )
            .unwrap();
        assert!(matches!(sessions.fix_session("vault-session"), Ok(None)));
        assert_eq!(
            permission_verdict_for_session(
                &sessions,
                &crate::workarounds::fix_worktree::FixStarts::default(),
                "vault-session",
                fix.worktree.join("app.ts").to_str()
            ),
            PermissionVerdict::Ask
        );
        assert_eq!(
            permission_verdict_for_session(
                &sessions,
                &crate::workarounds::fix_worktree::FixStarts::default(),
                "vault-session",
                fix.elsewhere.join("inside.md").to_str()
            ),
            PermissionVerdict::AllowInsideVault
        );
    }

    // Binding resolution is Unix-only, as for Harness; elsewhere every file asks.
    #[cfg(unix)]
    #[test]
    fn the_code_folder_is_the_one_granted_binding_and_nothing_else() {
        use crate::vault::grants::{EnforcedScope, grant_source_root};
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-acp-code-binding");
        std::fs::create_dir_all(base.join("vault/.ontology-atlas")).unwrap();
        std::fs::create_dir_all(base.join("repo")).unwrap();
        std::fs::create_dir_all(base.join("other")).unwrap();
        let base = crate::verbatim::canonicalize(&base).unwrap();
        let (vault, repo, other) = (base.join("vault"), base.join("repo"), base.join("other"));
        let bind = |rows: &[(&str, &Path)]| {
            let bindings: Vec<serde_json::Value> = rows
                .iter()
                .map(|(slug, root)| {
                    let root_text = root.to_string_lossy();
                    let id = crate::source_digest(&[b"folder", root_text.as_bytes()]);
                    serde_json::json!({"projectSlug": slug, "sourceId": id, "rootPath": root_text, "kind": "folder", "boundAt": "2026-11-24", "receipt": {"projectSlug": slug, "sourceId": id, "sourceKind": "folder"}})
                })
                .collect();
            std::fs::write(
                vault.join(".ontology-atlas/project-sources.json"),
                serde_json::json!({"contractVersion": 1, "bindings": bindings}).to_string(),
            )
            .unwrap();
        };
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));

        bind(&[("project", &repo)]);
        assert_eq!(
            connected_code_folder(&vault),
            None,
            "a folder without a source grant gives none"
        );

        grant_source_root(&repo);
        assert_eq!(
            connected_code_folder(&vault),
            Some(repo.clone()),
            "the one granted binding is the code folder"
        );

        grant_source_root(&other);
        bind(&[("project", &repo), ("second", &other)]);
        assert_eq!(
            connected_code_folder(&vault),
            None,
            "two projects give none"
        );

        bind(&[]);
        assert_eq!(connected_code_folder(&vault), None, "no binding gives none");
    }

    #[cfg(unix)]
    #[test]
    fn before_any_binding_the_granted_project_above_an_atlas_vault_is_the_code_folder() {
        use crate::vault::grants::{EnforcedScope, grant_source_root};
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-acp-code-project");
        std::fs::create_dir_all(base.join("product/atlas")).unwrap();
        std::fs::create_dir_all(base.join("plain/notes")).unwrap();
        let base = crate::verbatim::canonicalize(&base).unwrap();
        let (project, vault) = (base.join("product"), base.join("product/atlas"));
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));

        assert_eq!(
            connected_code_folder(&vault),
            None,
            "a project that is not a granted source gives none"
        );
        grant_source_root(&project);
        assert_eq!(
            connected_code_folder(&vault),
            Some(project),
            "the granted project the vault sits in is the code folder"
        );
        grant_source_root(&base.join("plain"));
        assert_eq!(
            connected_code_folder(&base.join("plain/notes")),
            None,
            "a vault not named atlas has no project above it"
        );
    }
}
