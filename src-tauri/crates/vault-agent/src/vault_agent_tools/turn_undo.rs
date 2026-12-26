//! The undo record of one turn of the built-in agent. The turn makes one tool call at a time, so
//! every write is a group of its own, less what others saved meanwhile.

use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use agent_undo::{AgentWindow, UndoStore};
use tauri::async_runtime::{JoinHandle, block_on, spawn_blocking};

use crate::llm::TurnUndo;

/// A folder slower than this to read is not read once more before each write.
const SLOW_SCAN: Duration = Duration::from_secs(1);
/// A disk's clock may stand a few milliseconds behind the app's.
const CLOCK_STEP_MS: i64 = 20;

struct Turn {
    store: UndoStore,
    conversation: String,
    id: String,
}

/// How one reading of the folder into a group ended.
struct Scan {
    window: AgentWindow,
    is_recorded: bool,
    took: Duration,
}

impl Turn {
    fn close_group(&self, join: Join, window: AgentWindow) -> Scan {
        let began = Instant::now();
        let closed = self.store.close_group(
            &self.conversation,
            &self.id,
            join == Join::Latest,
            window.clone(),
        );
        if let Err(error) = &closed {
            log::warn!("a write of the agent joins the next group of its undo: {error}");
        }
        Scan {
            window,
            is_recorded: closed.is_ok(),
            took: began.elapsed(),
        }
    }

    fn end(&self, join: Join, window: AgentWindow) {
        let ended = self
            .store
            .end_turn(&self.conversation, &self.id, join == Join::Latest, window);
        // A reloaded page and a quit end every open turn themselves.
        if let Err(error) = ended {
            log::warn!("the undo record of a turn was not closed here: {error}");
        }
    }
}

/// Where the next group goes: what a failed reading missed is still on the disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Join {
    Apart,
    Latest,
}

pub(super) struct StoredTurn {
    turn: Arc<Turn>,
    next: Join,
    /// Since when the agent may have written what no group holds yet.
    unrecorded_since_ms: Option<i64>,
    last_scan: Duration,
    /// The group of the last write, closed while the model answers.
    closing: Option<JoinHandle<Scan>>,
}

impl StoredTurn {
    pub(super) fn begin(vault_path: &str, conversation: &str) -> Result<Self, String> {
        // The MCP server writes, not the app's own write commands: a write through those during the
        // turn stays the person's.
        let (store, begun) = granted_vault::begin_turn(vault_path, conversation, false)?;
        Ok(Self {
            turn: Arc::new(Turn {
                store,
                conversation: conversation.to_string(),
                id: begun.turn_id,
            }),
            next: Join::Apart,
            unrecorded_since_ms: None,
            last_scan: Duration::ZERO,
            closing: None,
        })
    }

    fn settle(&mut self) {
        let Some(closing) = self.closing.take() else {
            return;
        };
        if let Ok(scan) = block_on(closing) {
            self.learn(&scan);
        } else {
            self.next = Join::Latest;
        }
    }

    fn learn(&mut self, scan: &Scan) {
        self.last_scan = scan.took;
        if scan.is_recorded {
            self.next = Join::Apart;
            return;
        }
        self.next = Join::Latest;
        if let AgentWindow::Since(since_ms) = scan.window {
            self.unrecorded_since_ms = Some(since_ms);
        }
    }

    fn window(&mut self) -> AgentWindow {
        self.unrecorded_since_ms.take().map_or_else(
            || AgentWindow::QuietUntil(now_ms() - CLOCK_STEP_MS),
            AgentWindow::Since,
        )
    }
}

impl TurnUndo for StoredTurn {
    fn before_write(&mut self) {
        self.settle();
        if self.unrecorded_since_ms.is_some() {
            return;
        }
        if self.last_scan <= SLOW_SCAN {
            let window = self.window();
            let scan = self.turn.close_group(self.next, window);
            self.learn(&scan);
        }
        self.unrecorded_since_ms = Some(now_ms() - CLOCK_STEP_MS);
    }

    fn after_write(&mut self) {
        let (turn, next, window) = (Arc::clone(&self.turn), self.next, self.window());
        self.closing = Some(spawn_blocking(move || turn.close_group(next, window)));
    }
}

impl Drop for StoredTurn {
    fn drop(&mut self) {
        self.settle();
        let (turn, next, window) = (Arc::clone(&self.turn), self.next, self.window());
        // Elsewhere, since a turn that panicked drops this while it unwinds, and the store takes a
        // call on such a thread for a reading that broke off.
        let ended = block_on(spawn_blocking(move || turn.end(next, window)));
        if let Err(error) = ended {
            log::warn!("the undo record of a turn was left open: {error}");
        }
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}

#[cfg(test)]
#[path = "turn_undo_tests.rs"]
mod tests;
