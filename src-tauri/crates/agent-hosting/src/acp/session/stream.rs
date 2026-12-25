//! What an agent program says, as the page's stream: its lines, its exit, its first download.

use super::AcpSessions;
use super::start::Started;
use agent_setup::agent_process::wait_tree;
use agent_setup::bounded_line::{BoundedLine, Line, MAX_LINE_BYTES};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Runtime};
use tokio::io::{AsyncRead, BufReader};

/// A channel fetches payloads of 8 KB or more; `app.emit` evaluates them as script.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AcpStreamEvent {
    Message { line: String },
    Stderr { line: String },
    Notice { message: String },
    Exit { code: Option<i32> },
}

pub(super) type AcpStream = tauri::ipc::Channel<AcpStreamEvent>;

const DEAD_SESSION_WINDOW: Duration = Duration::from_secs(10);

/// How long an exit waits for the last lines, once everything the agent started has ended.
pub(super) const LAST_LINES_WAIT: Duration = Duration::from_secs(1);

pub(super) const DEAD_SESSION_LOG_LINES: usize = 3;

pub(super) const DEAD_SESSION_LOG_CHARS: usize = 200;

/// Bounds a child's stderr in a log people paste into issues (three lines, 200 chars); it does not redact.
pub(super) fn clip_for_log(line: &str) -> String {
    let trimmed = line.trim();
    if trimmed.chars().count() <= DEAD_SESSION_LOG_CHARS {
        return trimmed.to_string();
    }
    let kept: String = trimmed.chars().take(DEAD_SESSION_LOG_CHARS).collect();
    format!("{kept}…")
}

/// What a pump reads in each line besides passing it to the page.
pub(super) enum LineWatch<R: Runtime> {
    /// The agent's stdout: each request is noted before the page sees it (`agent_said`).
    Requests {
        app: AppHandle<R>,
        session_id: String,
    },
    /// A child that dies at once leaves nothing else to quote.
    EarlyLines(Arc<Mutex<Vec<String>>>),
}

impl<R: Runtime> LineWatch<R> {
    fn read(&self, line: &str) {
        match self {
            Self::Requests { app, session_id } => {
                let Some(sessions) = app.try_state::<AcpSessions>() else {
                    return;
                };
                let named = format!("acp session {session_id}, which asked with no screen,");
                match sessions.agent_said(session_id, line) {
                    Ok(ending) => ending.run(app, named),
                    Err(err) => log::warn!("{named} kept running: {err}"),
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

/// Passes each line on until the output ends.
pub(super) async fn pass_lines<R: Runtime>(
    on_event: AcpStream,
    output: impl AsyncRead + Unpin,
    event: fn(String) -> AcpStreamEvent,
    watch: LineWatch<R>,
) {
    let mut reader = BufReader::new(output);
    let mut bounded = BoundedLine::new(MAX_LINE_BYTES);
    loop {
        let said = match bounded.read_async(&mut reader).await {
            Ok(Some(Line::Whole(bytes))) => {
                let line = acp_line_text(bytes);
                watch.read(&line);
                event(line)
            }
            Ok(Some(Line::TooLong { .. })) => AcpStreamEvent::Notice {
                message: format!("dropped-line:acp line exceeded {MAX_LINE_BYTES} bytes"),
            },
            Ok(None) => return,
            Err(err) => {
                let _ = on_event.send(AcpStreamEvent::Notice {
                    message: format!("dropped-line:{err}"),
                });
                return;
            }
        };
        let _ = on_event.send(said);
    }
}

pub(super) fn acp_line_text(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes)
        .unwrap_or_else(|invalid| String::from_utf8_lossy(invalid.as_bytes()).into_owned())
}

/// Passes on what the agent says until it has ended, and answers its session's id.
pub(super) fn tell_page(app: &AppHandle, started: Started, on_event: AcpStream) -> String {
    let Started {
        session_id,
        child,
        key,
        stdout,
        stderr,
        first_run,
    } = started;
    // The first stderr lines go to the exit log; silence is itself the clue.
    let early = Arc::new(Mutex::new(Vec::new()));
    let started_at = Instant::now();
    let said = tauri::async_runtime::spawn(pass_lines(
        on_event.clone(),
        stdout,
        |line| AcpStreamEvent::Message { line },
        LineWatch::Requests {
            app: app.clone(),
            session_id: session_id.clone(),
        },
    ));
    drop(tauri::async_runtime::spawn(pass_lines(
        on_event.clone(),
        stderr,
        |line| AcpStreamEvent::Stderr { line },
        LineWatch::<tauri::Wry>::EarlyLines(early.clone()),
    )));
    if let Some(first_run) = first_run {
        let on_event = on_event.clone();
        let tell = move |message| drop(on_event.send(AcpStreamEvent::Notice { message }));
        drop(tauri::async_runtime::spawn(first_run.tell(
            app.clone(),
            session_id.clone(),
            tell,
        )));
    }

    // Ends what the agent left running, unregisters the session, or sends go to a dead one, and
    // announces the exit. Until all is ended a Stop or a quit still finds it.
    let (app, id) = (app.clone(), session_id.clone());
    drop(tauri::async_runtime::spawn(async move {
        let exit = wait_tree(child, key).await;
        let code = exit.ok().and_then(|status| status.code());
        if !said.inner().is_finished() {
            let _ = tokio::time::timeout(LAST_LINES_WAIT, said).await;
        }
        log_exit(&id, code, &early, started_at);
        if let Some(state) = app.try_state::<AcpSessions>() {
            let _ = state.remove(&id);
        }
        let _ = on_event.send(AcpStreamEvent::Exit { code });
    }));
    session_id
}

pub(super) fn log_exit(
    session_id: &str,
    code: Option<i32>,
    early: &Mutex<Vec<String>>,
    started_at: Instant,
) {
    log::info!("acp session {session_id} exited with code {code:?}");
    let said = early.lock().map_or_default(|held| held.clone());
    for (index, line) in said.iter().enumerate() {
        log::info!("acp session {session_id} said [{index}]: {line}");
    }
    if said.is_empty() && started_at.elapsed() < DEAD_SESSION_WINDOW {
        log::info!(
            "acp session {session_id} ended within {}s and printed nothing",
            DEAD_SESSION_WINDOW.as_secs()
        );
    }
}
