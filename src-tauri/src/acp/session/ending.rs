//! Ends agent programs by process key: one on Stop, a fix's, a reloaded or closed window's, and
//! all at quit.

use super::AcpSessions;
use super::agent_process::terminate_tree;
use super::registry::Holder;
use crate::child_process::process_key::ProcessKey;
use tauri::{AppHandle, Manager};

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
    pub(super) fn mark_fix_ended(&self, fix_id: &str) -> Result<Vec<(String, ProcessKey)>, String> {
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

    /// The page of `window` is reloading, so its conversations have no screen. Each session of the
    /// window, a fix's included, is marked orphaned; one that waits on an answer is ended now, and
    /// one still working is ended when it next asks (`agent_said`).
    pub(crate) fn end_window(&self, window: &str) -> Result<(), String> {
        self.end_window_with(window, terminate_tree)
    }

    pub(super) fn end_window_with(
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
        self.close_window_with(window, terminate_tree)
    }

    pub(super) fn close_window_with(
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

    /// Stops every listed session, whether or not one fails, and forgets only those that stopped:
    /// a failed one stays, so a retry and the quit drain still reach it. Answers the first failure.
    pub(super) fn end_each(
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

    /// Removes the session if it is still the process that stopped.
    pub(super) fn forget_stopped(&self, session_id: &str, key: ProcessKey) -> Result<(), String> {
        let mut map = self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?;
        if map.get(session_id).is_some_and(|handle| handle.key == key) {
            map.remove(session_id);
        }
        Ok(())
    }

    pub(super) fn drain_keys(&self) -> Result<Vec<ProcessKey>, String> {
        Ok(self
            .0
            .lock()
            .map_err(|_| "session-registry-poisoned".to_string())?
            .drain()
            .map(|(_, handle)| handle.key)
            .collect())
    }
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
        let _ = terminate_tree(key);
    }
}
