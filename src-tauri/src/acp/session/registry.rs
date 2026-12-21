//! Which agent programs run, for which window and folder, and what each side of the conversation
//! still waits on.

use super::fix_scope;
use super::requests::RequestId;
use super::send::{QUEUED_LINES, QueuedLine, spawn_stdin_writer};
use crate::child_process::process_key::ProcessKey;
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio::sync::mpsc;

type Registry = HashMap<String, Arc<AcpSessionHandle>>;

/// Every remaining session ends at app shutdown.
#[derive(Default)]
pub(crate) struct AcpSessions(Mutex<Registry>);

pub(super) struct AcpSessionHandle {
    pub(super) key: ProcessKey,
    /// The label of the window whose page started the session; only that page holds its stream.
    pub(super) window: String,
    pub(super) exchange: Mutex<Exchange>,
    /// Normalized by `acp_start`; the screen cannot reselect it.
    pub(super) vault_root: PathBuf,
    /// Set only for a session `acp_start` began for one fix; its folders are found again per question.
    pub(super) fix: Option<fix_scope::FixSession>,
    /// To the session's writer thread, the only code that touches its stdin.
    pub(super) lines: mpsc::Sender<QueuedLine>,
}

/// What each side waits on from the other, and whether a page still holds the conversation.
#[derive(Default)]
pub(super) struct Exchange {
    /// Requests the agent sent that no line written to it has answered yet.
    pub(super) unanswered: HashSet<RequestId>,
    /// The page's `session/prompt` requests, recorded before they are written, that the agent
    /// has not answered yet. Their ids are the page's own, apart from the agent's.
    pub(super) prompts: HashSet<RequestId>,
    pub(super) holder: Holder,
}

/// Where a conversation stands, as far as its two waiting sets tell.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Turn {
    /// The agent waits on an answer only a page can give.
    WaitingOnPage,
    /// A prompt is in flight and the agent asks nothing yet.
    Working,
    /// No prompt is in flight and nothing is asked.
    Idle,
}

impl Exchange {
    pub(super) fn turn(&self) -> Turn {
        if !self.unanswered.is_empty() {
            Turn::WaitingOnPage
        } else if self.prompts.is_empty() {
            Turn::Idle
        } else {
            Turn::Working
        }
    }
}

#[derive(Default, Clone, Copy, PartialEq, Eq)]
pub(super) enum Holder {
    #[default]
    Page,
    /// The page reloaded or closed: no screen will answer the agent's next request.
    Orphaned,
}

impl AcpSessions {
    /// The registry, or `session-registry-poisoned` once a panic broke it.
    pub(super) fn map(&self) -> Result<MutexGuard<'_, Registry>, String> {
        self.0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())
    }

    #[cfg(test)]
    pub(super) fn insert<W: Write + Send + 'static>(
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
        self.map()?.insert(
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

    pub(super) fn vault_root(&self, session_id: &str) -> Result<PathBuf, String> {
        let map = self.map()?;
        map.get(session_id)
            .map(|handle| handle.vault_root.clone())
            .ok_or_else(|| "session-not-found".to_string())
    }

    /// The fix a session was started for; `Ok(None)` for every other session.
    pub(crate) fn fix_session(
        &self,
        session_id: &str,
    ) -> Result<Option<fix_scope::FixSession>, String> {
        let map = self.map()?;
        map.get(session_id)
            .map(|handle| handle.fix.clone())
            .ok_or_else(|| "session-not-found".to_string())
    }

    pub(super) fn handle(&self, session_id: &str) -> Result<Option<Arc<AcpSessionHandle>>, String> {
        Ok(self.map()?.get(session_id).cloned())
    }

    pub(super) fn key(&self, session_id: &str) -> Result<Option<ProcessKey>, String> {
        Ok(self.map()?.get(session_id).map(|handle| handle.key))
    }

    pub(super) fn contains(&self, session_id: &str) -> bool {
        self.0.lock().is_ok_and(|map| map.contains_key(session_id))
    }

    pub(super) fn remove(&self, session_id: &str) -> Result<(), String> {
        self.map()?.remove(session_id);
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
}

impl AcpSessionHandle {
    /// A panic while the lock was held leaves a set and a holder, both still whole.
    pub(super) fn exchange(&self) -> MutexGuard<'_, Exchange> {
        self.exchange.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
