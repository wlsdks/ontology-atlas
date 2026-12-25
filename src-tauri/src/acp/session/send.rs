//! Writes lines to an agent's stdin in order, each within its deadline, holding neither a registry
//! lock nor a thread while it waits.

use super::AcpSessions;
use super::registry::Holder;
use super::requests::Message;
use std::time::Duration;
use tokio::io::{AsyncWrite, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot};

/// `readAcpTrouble` files a code holding "timeout" under the screen's not-responding message.
pub(super) const WRITE_TIMEOUT: &str = "write-timeout";

/// The writer ended before the line was written; only a panic while writing ends it early.
const WRITER_GONE: &str = "session-stdin-poisoned";

/// Lines one session holds while its agent reads an earlier one.
pub(super) const QUEUED_LINES: usize = 16;

pub(super) struct QueuedLine {
    line: String,
    written: oneshot::Sender<Result<(), String>>,
}

/// Writes a session's lines in the order they were queued. It ends once the session's handle and
/// every send holding a sender are gone.
pub(super) async fn write_lines(
    mut stdin: impl AsyncWrite + Unpin,
    mut lines: mpsc::Receiver<QueuedLine>,
) {
    while let Some(QueuedLine { mut line, written }) = lines.recv().await {
        // Its sender was already told it failed; written now, the agent would still act on it.
        if written.is_closed() {
            continue;
        }
        line.push('\n');
        let result = match stdin.write_all(line.as_bytes()).await {
            Ok(()) => stdin.flush().await,
            Err(error) => Err(error),
        };
        let _ = written.send(result.map_err(|err| format!("write-failed:{err}")));
    }
}

impl AcpSessions {
    /// Refuses the raw road of a page to an agent whose conversation the app holds: what it is told and how it
    /// is ended goes through the acts, with their line in the log and their check of who asks.
    pub(super) fn is_of_a_page(&self, session_id: &str) -> Result<(), String> {
        let map = self.map()?;
        let handle = map.sessions.get(session_id);
        let holder = handle
            .map(|handle| handle.exchange.lock().map(|exchange| exchange.holder))
            .transpose();
        match holder.map_err(|_| "session-registry-poisoned")? {
            Some(Holder::App) => Err("session-not-found".to_string()),
            _ => Ok(()),
        }
    }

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
        let line = match &message {
            Message::Opening(_) => match self.handle(session_id)? {
                Some(handle) => handle.kept_allows.told_in(line)?,
                None => line,
            },
            _ => line,
        };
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
