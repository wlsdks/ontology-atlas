//! Ends agent programs by process key: one on Stop, a fix's, a reloaded or closed window's, and
//! all at quit.

use super::AcpSessions;
use super::agent_process::{Tree, ask_tree, end_tree, terminate_tree, terminate_trees};
use super::registry::{Holder, ProgramOfStart, Registry, Takes, Turn};
use machine_calls::process_key::ProcessKey;
use std::process::Child;
use std::sync::PoisonError;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Runtime};

/// Sessions chosen to end, each with the process it was started as.
#[must_use]
#[derive(Default)]
pub(super) struct Ending(Vec<(String, ProcessKey)>);

impl Ending {
    pub(super) fn each(chosen: impl Iterator<Item = (String, ProcessKey)>) -> Self {
        Self(chosen.collect())
    }

    pub(super) fn one(session_id: &str, key: ProcessKey) -> Self {
        Self(vec![(session_id.to_string(), key)])
    }

    pub(super) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Ends them on a blocking thread, since each gets a moment to exit. `named` is what the log
    /// says kept running if one does not.
    pub(super) fn run<R: Runtime>(self, app: &AppHandle<R>, named: String) {
        if self.is_empty() {
            return;
        }
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(err) = app.state::<AcpSessions>().end_each(self, terminate_tree) {
                log::warn!("{named} kept running: {err}");
            }
        });
    }
}

/// How a window's page went away.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum PageGone {
    /// A new page loads under the same label, but it reattaches to no session.
    Reloaded,
    /// No page returns under the label.
    Closed,
}

/// The page of `window` is gone. Its sessions are marked orphaned here, on the caller's thread,
/// before a new page can start one; the ends run on a blocking thread, since each agent gets a
/// moment to exit.
pub(crate) fn page_gone<R: Runtime>(app: &AppHandle<R>, window: &str, gone: PageGone) {
    let ending = match app.state::<AcpSessions>().orphan_window(window, gone) {
        Ok(ending) => ending,
        Err(err) => {
            log::warn!("acp sessions of window {window} kept running: {err}");
            return;
        }
    };
    ending.run(app, format!("acp sessions of window {window}"));
}

/// Every write is to ask from now on, and an agent whose page is gone has nobody who would ask or stop it.
pub(crate) fn end_orphans<R: Runtime>(app: &AppHandle<R>) {
    match app.state::<AcpSessions>().orphans() {
        Ok(ending) => ending.run(app, "an acp session without a page".to_string()),
        Err(err) => log::warn!("acp sessions without a page kept running: {err}"),
    }
}

impl AcpSessions {
    /// Ends the session's process group, then forgets it; a stop that fails keeps the handle, so
    /// Stop pressed again tries again and the quit drain still reaches the agent.
    pub(super) fn stop(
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

    /// Asks it to end. One that still runs stays a session of the app.
    pub(super) fn ask_to_stop(&self, session_id: &str) -> Result<Tree, String> {
        let Some(key) = self.key(session_id)? else {
            return Ok(Tree::Gone);
        };
        let became = ask_tree(key)?;
        if became == Tree::Gone {
            self.forget_stopped(session_id, key)?;
        }
        Ok(became)
    }

    /// Ends an agent whose page went while it started, and forgets it. Nothing waits for `child` yet,
    /// so this thread collects it.
    pub(super) fn end_start(
        &self,
        session_id: &str,
        mut child: Child,
        key: ProcessKey,
    ) -> Result<(), String> {
        end_tree(&mut child, key).map_err(|err| format!("failed to end {}: {err}", key.pid()))?;
        self.forget_stopped(session_id, key)
    }

    /// Ends every conversation started for `fix_id`, its agent's whole process group with it, and
    /// waits until they are gone: a job the agent left running in the background must not change
    /// the fix's files while Atlas commits, reads or deletes them. A conversation the person goes
    /// on with starts again.
    pub(crate) fn end_fix(&self, fix_id: &str) -> Result<(), String> {
        self.end_fix_with(fix_id, terminate_tree)
    }

    pub(super) fn end_fix_with(
        &self,
        fix_id: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let ending = self.mark_fix_ended(fix_id)?;
        self.end_each(ending, terminate)
    }

    /// Marks every session started for `fix_id` ended, so none keeps a folder even if a new fix is
    /// started later under the same name, and answers each one's id and process. The sessions
    /// stay registered until they are proven stopped.
    fn mark_fix_ended(&self, fix_id: &str) -> Result<Ending, String> {
        Ok(Ending(
            self.map()?
                .sessions
                .iter()
                .filter_map(|(id, handle)| {
                    let fix = handle.fix.as_ref().filter(|fix| fix.fix_id == fix_id)?;
                    fix.ended.store(true, std::sync::atomic::Ordering::Relaxed);
                    Some((id.clone(), handle.key))
                })
                .collect(),
        ))
    }

    pub(super) fn orphans(&self) -> Result<Ending, String> {
        let registry = self.map()?;
        let orphans = registry
            .sessions
            .iter()
            .filter(|(_, handle)| handle.exchange().holder == Holder::Orphaned);
        Ok(Ending::each(
            orphans.map(|(id, handle)| (id.clone(), handle.key)),
        ))
    }

    /// Marks each session of `window`, a fix's included, orphaned, and answers those to end now:
    /// at a close every one; at a reload one that waits on an answer or has no prompt in flight,
    /// since no page reattaches to it, unless the app holds its conversation. One still working on a prompt is ended when it next asks
    /// (`agent_said`), and so is one whose end here fails.
    pub(super) fn orphan_window(&self, window: &str, gone: PageGone) -> Result<Ending, String> {
        let mut registry = self.map()?;
        registry.page_gone(window);
        Ok(Ending(
            registry
                .sessions
                .iter()
                .filter(|(_, handle)| handle.window == window)
                .filter_map(|(id, handle)| {
                    let mut exchange = handle.exchange();
                    if exchange.holder == Holder::App && gone == PageGone::Reloaded {
                        return None;
                    }
                    exchange.holder = Holder::Orphaned;
                    let ends = match gone {
                        PageGone::Closed => true,
                        PageGone::Reloaded => exchange.turn() != Turn::Working,
                    };
                    ends.then(|| (id.clone(), handle.key))
                })
                .collect(),
        ))
    }

    /// Stops every listed session, whether or not one fails, and forgets only those that stopped:
    /// a failed one stays, so a retry and the quit drain still reach it. Answers the first failure.
    pub(super) fn end_each(
        &self,
        ending: Ending,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut first_failure = None;
        for (session_id, key) in ending.0 {
            match terminate(key) {
                Ok(()) => self.forget_stopped(&session_id, key)?,
                Err(err) => {
                    first_failure.get_or_insert(err);
                }
            }
        }
        first_failure.map_or(Ok(()), Err)
    }

    /// Removes the session if it is still the process that stopped.
    fn forget_stopped(&self, session_id: &str, key: ProcessKey) -> Result<(), String> {
        let mut map = self.map()?;
        if map
            .sessions
            .get(session_id)
            .is_some_and(|handle| handle.key == key)
        {
            map.forget(session_id, Instant::now());
        }
        Ok(())
    }

    /// Hands over every session to end as the app quits, and takes none from here on. A quit passes here
    /// at each of its events.
    pub(super) fn drain_keys(&self) -> Result<Vec<ProcessKey>, String> {
        let mut registry = self.map()?;
        if registry.takes == Takes::Agents {
            registry.takes = Takes::NoneSince(Instant::now());
        }
        let drained = registry.sessions.drain();
        Ok(drained.map(|(_, handle)| handle.key).collect())
    }

    /// Waits until no start has a program left that only it could end. Whether that was within `limit`
    /// of when the app began to quit, however many of its events ask.
    pub(super) fn starts_are_over(&self, limit: Duration) -> bool {
        let has_a_program = |registry: &mut Registry| {
            let mut starting = registry.starting.values();
            starting.any(|start| start.program == ProgramOfStart::MayRun)
        };
        let registry = self.registry_or_broken();
        let left = match registry.takes {
            Takes::Agents => limit,
            Takes::NoneSince(quits) => limit.saturating_sub(quits.elapsed()),
        };
        let waited = self
            .hold_over
            .wait_timeout_while(registry, left, has_a_program);
        !waited.unwrap_or_else(PoisonError::into_inner).1.timed_out()
    }
}

/// How long a quit waits for a start to end its refused program, which takes `end_tree` two seconds.
const START_ENDS_WITHIN: Duration = Duration::from_secs(3);

/// Otherwise closing the window leaves adapters and grandchildren running.
pub(crate) fn terminate_all_acp_sessions(app: &AppHandle) {
    log::info!("acp sessions ending because the app is shutting down");
    let Some(state) = app.try_state::<AcpSessions>() else {
        return;
    };
    let Ok(keys) = state.drain_keys() else {
        return;
    };
    terminate_trees(&keys);
    if !state.starts_are_over(START_ENDS_WITHIN) {
        log::warn!("an agent that was starting was left as the app closed");
    }
}
