//! Reads an agent's stdout and stderr line by line into the page's stream.

use super::AcpSessions;
use super::agent_process::{MAX_LINE_BYTES, read_bounded_line, terminate_tree};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, Runtime};

/// A channel fetches payloads of 8 KB or more; `app.emit` evaluates them as script.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum AcpStreamEvent {
    Message { line: String },
    Stderr { line: String },
    Notice { message: String },
    Exit { code: Option<i32> },
}

pub(super) type AcpStream = tauri::ipc::Channel<AcpStreamEvent>;

pub(super) const DEAD_SESSION_WINDOW: Duration = Duration::from_secs(10);

const DEAD_SESSION_LOG_LINES: usize = 3;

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
                if let Err(err) = sessions.agent_said(session_id, line, terminate_tree) {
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

pub(super) fn spawn_acp_line_pump<R: Runtime, S: std::io::Read + Send + 'static>(
    on_event: AcpStream,
    stream: S,
    event: fn(String) -> AcpStreamEvent,
    watch: LineWatch<R>,
) {
    std::thread::spawn(move || {
        let mut reader = std::io::BufReader::new(stream);
        loop {
            match read_bounded_line(&mut reader, MAX_LINE_BYTES) {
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

pub(super) fn acp_line_text(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes)
        .unwrap_or_else(|invalid| String::from_utf8_lossy(invalid.as_bytes()).into_owned())
}
