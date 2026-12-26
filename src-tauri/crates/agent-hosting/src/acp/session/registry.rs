//! Which agent programs run, for which window and folder, and what each side of the conversation
//! still waits on.

use super::fix_scope;
use super::hand_server::{HandNow, HandServer};
use super::kept_allows::KeptAllows;
use super::requests::RequestId;
use super::send::{QUEUED_LINES, QueuedLine, write_lines};
use machine_calls::process_key::ProcessKey;
use machine_facts::TABLE_KEPT_FOR;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Instant;
use tokio::io::AsyncWrite;
use tokio::sync::mpsc;

/// The running sessions, and how often each window's page has gone, under one lock so a start
/// and a reload are ordered.
#[derive(Default)]
pub(super) struct Registry {
    pub(super) sessions: HashMap<String, Arc<AcpSessionHandle>>,
    /// Each agent forgotten, for as long as a table of processes that names it may still be told.
    ended: Vec<(ProcessKey, Instant)>,
    loads: HashMap<String, Generation>,
    /// Starts asked for whose session is not registered yet.
    pub(super) starting: HashMap<u64, StartingChat>,
    pub(super) next_start: u64,
    /// Runtimes being removed; a start of one waits.
    pub(super) on_hold: HashSet<String>,
    pub(super) takes: Takes,
}

/// Whether an agent may still start.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum Takes {
    #[default]
    Agents,
    /// The app quits and has ended its agents since then: nothing would end one that comes now.
    NoneSince(Instant),
}

/// The app quit while the agent started.
pub(super) const APP_QUITS: &str = "app-quits";

pub(super) struct StartingChat {
    pub(super) runtime_id: String,
    pub(super) folder: PathBuf,
    pub(super) program: ProgramOfStart,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum ProgramOfStart {
    NotYet,
    /// It runs, or is about to, and only the start itself could end it.
    MayRun,
}

impl Registry {
    /// Whoever asks lets go of the handle once the registry is free: its door tells others as it closes.
    #[must_use]
    pub(super) fn forget(
        &mut self,
        session_id: &str,
        now: Instant,
    ) -> Option<Arc<AcpSessionHandle>> {
        self.ended
            .retain(|(_, since)| now.duration_since(*since) < TABLE_KEPT_FOR);
        let gone = self.sessions.remove(session_id);
        self.ended
            .extend(gone.iter().map(|handle| (handle.key, now)));
        gone
    }

    pub(super) fn ended_lately(&self, now: Instant) -> Vec<ProcessKey> {
        let ended = self.ended.iter();
        ended
            .filter(|(_, since)| now.duration_since(*since) < TABLE_KEPT_FOR)
            .map(|(key, _)| *key)
            .collect()
    }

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

/// Whether whoever asked for a session still holds it when it is registered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Registered {
    Held,
    /// The page went while the session started; nothing will answer it.
    Orphaned,
}

/// An agent program Atlas runs for one conversation, and the folder it works in.
#[derive(Debug, Clone)]
pub struct HostedAgent {
    pub key: ProcessKey,
    pub runtime_id: String,
    pub folder: PathBuf,
}

/// Every remaining session ends at app shutdown.
#[derive(Default)]
pub struct AcpSessions {
    registry: Mutex<Registry>,
    /// Told when a runtime is no longer being removed, and when a start is over.
    pub(super) hold_over: Condvar,
}

/// What a session is registered with.
pub(super) struct NewSession {
    pub(super) runtime_id: String,
    pub(super) key: ProcessKey,
    pub(super) page: WindowPage,
    /// Normalized by `acp_start`.
    pub(super) vault_root: PathBuf,
    /// Set only for a session begun for one fix.
    pub(super) fix: Option<fix_scope::FixSession>,
    pub(super) kept_allows: KeptAllows,
    /// Set only for a chat that may use the person's apps.
    pub(super) hand: Option<HandServer>,
}

pub(super) struct AcpSessionHandle {
    pub(super) runtime_id: String,
    pub(super) key: ProcessKey,
    /// The label of the window whose page started the session; only that page holds its stream.
    pub(super) window: String,
    pub(super) exchange: Mutex<Exchange>,
    /// Normalized by `acp_start`; the screen cannot reselect it.
    pub(super) vault_root: PathBuf,
    /// Set only for a session `acp_start` began for one fix; its folders are found again per question.
    pub(super) fix: Option<fix_scope::FixSession>,
    pub(super) kept_allows: KeptAllows,
    /// Its door closes as the last holder of this handle lets go.
    pub(super) hand: Option<HandServer>,
    /// To the session's writer, the only code that touches its stdin.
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
    pub(super) opening: Opening,
    pub(super) holder: Holder,
}

/// Whether the agent has opened the conversation the session was started for.
#[derive(Default, PartialEq, Eq)]
pub(super) enum Opening {
    /// The page and the agent still introduce themselves.
    #[default]
    NotAsked,
    /// The page asked for a conversation, new or past, under this id.
    Asked(RequestId),
    /// The agent answered; whatever it said, no start is under way.
    Answered,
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

    /// Whether ending the agent now would cut the person off: it works, waits for an answer, or
    /// the conversation is still opening.
    pub(super) fn is_busy(&self) -> bool {
        self.turn() != Turn::Idle || self.opening != Opening::Answered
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
        self.registry
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())
    }

    /// The registry even after a panic: its maps are whole, and a guard must still let go.
    pub(super) fn registry_or_broken(&self) -> MutexGuard<'_, Registry> {
        self.registry.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The page of `window` that asks now; read before a start's slow work, so a reload during it
    /// is seen at registration.
    pub(super) fn page_of(&self, window: &str) -> WindowPage {
        WindowPage {
            label: window.to_string(),
            generation: self
                .registry
                .lock()
                .map_or_default(|registry| registry.generation(window)),
        }
    }

    #[cfg(any(test, feature = "test-hooks"))]
    pub fn insert<W: std::io::Write + Send + Unpin + 'static>(
        &self,
        session_id: String,
        pid: u32,
        vault_root: PathBuf,
        stdin: W,
    ) -> Result<(), String> {
        self.insert_session(
            session_id,
            NewSession {
                runtime_id: "claude-acp".to_string(),
                key: ProcessKey::fixture(pid),
                page: self.page_of("main"),
                vault_root,
                fix: None,
                kept_allows: KeptAllows::None,
                hand: None,
            },
            super::test_support::AtOnce(stdin),
        )
        .map(drop)
    }

    /// A session with no process behind it, working in `folder`, for the fix when there is one.
    #[cfg(test)]
    pub(in crate::acp) fn run_in(
        &self,
        session_id: &str,
        folder: &std::path::Path,
        fix: Option<fix_scope::FixSession>,
    ) {
        let session = NewSession {
            runtime_id: "claude-acp".to_string(),
            key: ProcessKey::fixture(36),
            page: self.page_of("main"),
            vault_root: folder.to_path_buf(),
            fix,
            kept_allows: KeptAllows::None,
            hand: None,
        };
        self.insert_session(session_id.to_string(), session, tokio::io::sink())
            .expect("the session is registered");
    }

    /// The session ends as on Stop, with no process behind it.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn end_stand_in(&self, session_id: &str) -> Result<(), String> {
        self.stop(session_id, |_| Ok(()))
    }

    /// Registers a started session; one whose page went since `page` was read is registered
    /// orphaned. Refused once the app quits: whoever started the agent ends it.
    pub(super) fn insert_session(
        &self,
        session_id: String,
        session: NewSession,
        stdin: impl AsyncWrite + Send + Unpin + 'static,
    ) -> Result<Registered, String> {
        let NewSession {
            runtime_id,
            key,
            page,
            vault_root,
            fix,
            kept_allows,
            hand,
        } = session;
        let (lines, queued) = mpsc::channel(QUEUED_LINES);
        let mut registry = self.map()?;
        if registry.takes != Takes::Agents {
            return Err(APP_QUITS.to_string());
        }
        drop(tauri::async_runtime::spawn(write_lines(stdin, queued)));
        let is_same_page = registry.generation(&page.label) == page.generation;
        let (registered, holder) = if is_same_page {
            (Registered::Held, Holder::Page)
        } else {
            (Registered::Orphaned, Holder::Orphaned)
        };
        registry.sessions.insert(
            session_id,
            Arc::new(AcpSessionHandle {
                runtime_id,
                key,
                window: page.label,
                exchange: Mutex::new(Exchange {
                    holder,
                    ..Exchange::default()
                }),
                vault_root,
                fix,
                kept_allows,
                hand,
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

    /// Whether an allow the program keeps in a file lets a write of it go without a question.
    pub(super) fn keeps_an_allow(&self, session_id: &str) -> bool {
        // Read before the file is: the registry is not held through it.
        let handle = self.handle(session_id);
        handle.map_or(true, |handle| {
            handle.is_some_and(|handle| handle.kept_allows.let_a_write_go())
        })
    }

    /// `None` for a session that was handed none, or is gone.
    pub(super) fn hand_now(&self, session_id: &str) -> Option<HandNow> {
        let handle = self.handle(session_id).ok()??;
        handle.hand.as_ref().map(HandServer::now)
    }

    pub(super) fn handle(&self, session_id: &str) -> Result<Option<Arc<AcpSessionHandle>>, String> {
        Ok(self.map()?.sessions.get(session_id).cloned())
    }

    pub(super) fn contains(&self, session_id: &str) -> bool {
        self.registry
            .lock()
            .is_ok_and(|registry| registry.sessions.contains_key(session_id))
    }

    pub(super) fn remove(&self, session_id: &str) -> Result<(), String> {
        let gone = self.map()?.forget(session_id, Instant::now());
        drop(gone);
        Ok(())
    }

    /// The agents of the sessions that ended so lately that a table of processes may still name them.
    pub fn ended_lately(&self) -> Vec<ProcessKey> {
        let registry = self.registry.lock();
        registry.map_or_default(|registry| registry.ended_lately(Instant::now()))
    }

    /// Each running session's process and the folder it works in, for Work status.
    pub fn hosted_agents(&self) -> Vec<HostedAgent> {
        self.registry.lock().map_or_default(|registry| {
            registry
                .sessions
                .values()
                .map(|handle| HostedAgent {
                    key: handle.key,
                    runtime_id: handle.runtime_id.clone(),
                    folder: handle.vault_root.clone(),
                })
                .collect()
        })
    }
}

impl AcpSessionHandle {
    /// Nothing the agent asks of the hand from here on reaches an app.
    pub(super) fn stop_hand(&self) {
        if let Some(hand) = &self.hand {
            hand.stopped();
        }
    }

    /// A panic while the lock was held leaves a set and a holder, both still whole.
    pub(super) fn exchange(&self) -> MutexGuard<'_, Exchange> {
        self.exchange.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
