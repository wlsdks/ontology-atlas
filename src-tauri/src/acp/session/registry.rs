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

/// The running sessions, and how often each window's page has gone, under one lock so a start
/// and a reload are ordered.
#[derive(Default)]
pub(super) struct Registry {
    pub(super) sessions: HashMap<String, Arc<AcpSessionHandle>>,
    loads: HashMap<String, Generation>,
}

impl Registry {
    /// A window's page went away: a start its old page asked for no longer belongs to a page.
    pub(super) fn page_gone(&mut self, window: &str) {
        self.loads.entry(window.to_string()).or_default().0 += 1;
    }

    fn generation(&self, window: &str) -> Generation {
        self.loads.get(window).copied().unwrap_or_default()
    }
}

/// How many times a window's page has gone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct Generation(u64);

/// The window a start was asked from, and which of its pages asked, read when the start began.
pub(super) struct WindowPage {
    label: String,
    generation: Generation,
}

/// Whether the page that asked for a session still holds it when it is registered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Registered {
    ForPage,
    /// The page went while the session started; nothing will answer it.
    Orphaned,
}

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

    /// The page of `window` that asks now; read before a start's slow work, so a reload during it
    /// is seen at registration.
    pub(super) fn page_of(&self, window: &str) -> WindowPage {
        WindowPage {
            label: window.to_string(),
            generation: self
                .0
                .lock()
                .map_or_default(|registry| registry.generation(window)),
        }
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
            self.page_of("main"),
            vault_root,
            None,
            stdin,
        )
        .map(drop)
    }

    /// Registers a started session; one whose page went since `page` was read is registered
    /// orphaned.
    pub(super) fn insert_with_fix<W: Write + Send + 'static>(
        &self,
        session_id: String,
        key: ProcessKey,
        page: WindowPage,
        vault_root: PathBuf,
        fix: Option<fix_scope::FixSession>,
        stdin: W,
    ) -> Result<Registered, String> {
        let (lines, queued) = mpsc::channel(QUEUED_LINES);
        spawn_stdin_writer(key.pid(), stdin, queued)?;
        let mut registry = self.map()?;
        let (registered, holder) = if registry.generation(&page.label) == page.generation {
            (Registered::ForPage, Holder::Page)
        } else {
            (Registered::Orphaned, Holder::Orphaned)
        };
        registry.sessions.insert(
            session_id,
            Arc::new(AcpSessionHandle {
                key,
                window: page.label,
                exchange: Mutex::new(Exchange {
                    holder,
                    ..Exchange::default()
                }),
                vault_root,
                fix,
                lines,
            }),
        );
        Ok(registered)
    }

    pub(super) fn vault_root(&self, session_id: &str) -> Result<PathBuf, String> {
        let map = self.map()?;
        map.sessions
            .get(session_id)
            .map(|handle| handle.vault_root.clone())
            .ok_or_else(|| "session-not-found".to_string())
    }

    /// The fix a session was started for; `Ok(None)` for every other session.
    pub(crate) fn fix_session(
        &self,
        session_id: &str,
    ) -> Result<Option<fix_scope::FixSession>, String> {
        let map = self.map()?;
        map.sessions
            .get(session_id)
            .map(|handle| handle.fix.clone())
            .ok_or_else(|| "session-not-found".to_string())
    }

    pub(super) fn handle(&self, session_id: &str) -> Result<Option<Arc<AcpSessionHandle>>, String> {
        Ok(self.map()?.sessions.get(session_id).cloned())
    }

    pub(super) fn key(&self, session_id: &str) -> Result<Option<ProcessKey>, String> {
        Ok(self
            .map()?
            .sessions
            .get(session_id)
            .map(|handle| handle.key))
    }

    pub(super) fn contains(&self, session_id: &str) -> bool {
        self.0
            .lock()
            .is_ok_and(|registry| registry.sessions.contains_key(session_id))
    }

    pub(super) fn remove(&self, session_id: &str) -> Result<(), String> {
        self.map()?.sessions.remove(session_id);
        Ok(())
    }

    /// Each running session's process and the folder it works in, for Work status.
    pub(crate) fn session_roots(&self) -> Vec<(ProcessKey, PathBuf)> {
        self.0.lock().map_or_default(|registry| {
            registry
                .sessions
                .values()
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
