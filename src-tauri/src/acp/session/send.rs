//! Writes lines to an agent's stdin in order, each within its deadline, holding no registry lock
//! while it waits.

use super::AcpSessions;
use super::requests::Message;
use std::io::Write;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};

/// `readAcpTrouble` files a code holding "timeout" under the screen's not-responding message.
pub(super) const WRITE_TIMEOUT: &str = "write-timeout";

/// The writer thread ended before the line was written; only a panic while writing ends it early.
const WRITER_GONE: &str = "session-stdin-poisoned";

/// Lines one session holds while its agent reads an earlier one.
pub(super) const QUEUED_LINES: usize = 16;

/// The system refused the session's writer thread, so its agent can be sent nothing.
const WRITER_NOT_STARTED: &str = "stdin-writer-failed";

pub(super) struct QueuedLine {
    line: String,
    written: oneshot::Sender<Result<(), String>>,
}

/// Writes a session's lines in the order they were queued; an agent that stops reading stalls
/// only this thread. It ends once the session's handle and every send holding a sender are gone.
pub(super) fn spawn_stdin_writer<W: Write + Send + 'static>(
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
    /// Queues the line behind the session's earlier ones and waits until it is written, or
    /// answers `write-timeout` once `deadline` passes, whether the line waited or was being written.
    /// A prompt in it is in flight from before it is queued; an answer in it closes the agent's
    /// request once written.
    pub(crate) async fn send_line(
        &self,
        session_id: &str,
        line: String,
        deadline: Duration,
    ) -> Result<(), String> {
        let message = Message::read(&line);
        self.page_sending(session_id, &message)?;
        let written = self.write_line(session_id, line, deadline).await;
        self.page_sent(session_id, &message, &written)?;
        written
    }

    async fn write_line(
        &self,
        session_id: &str,
        line: String,
        deadline: Duration,
    ) -> Result<(), String> {
        // The registry lock is let go before the wait, so a stalled agent cannot stop other
        // sessions, exit cleanup or the shutdown drain.
        let lines = {
            let map = self.map()?;
            map.sessions
                .get(session_id)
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
            .map_err(|_| WRITE_TIMEOUT.to_string())?
    }
}
