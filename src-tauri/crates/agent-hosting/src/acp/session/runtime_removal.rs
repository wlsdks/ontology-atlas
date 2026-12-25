//! Remove deletes the program, sign-in and settings a conversation runs on, so it first asks here:
//! one that works, starts or waits for the person refuses it, idle ones are ended, and a start asked
//! for meanwhile waits until the deletion is over.

use super::AcpSessions;
use super::ending::Ending;
use super::registry::{APP_QUITS, ProgramOfStart, Registry, StartingChat, Takes};
use agent_setup::agent_process::terminate_tree;
use machine_calls::process_key::ProcessKey;
use std::path::PathBuf;
use std::sync::{MutexGuard, PoisonError};

/// The folder of a conversation Remove would cut off.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct BusyChat {
    pub folder: PathBuf,
}

/// A start asked for, until its session is registered or it failed.
#[must_use]
pub(crate) struct Start<'a> {
    sessions: &'a AcpSessions,
    id: u64,
}

impl Start<'_> {
    /// Asked right before the program runs: from here a quit waits for this start.
    pub(super) fn may_run(&self) -> Result<(), String> {
        let mut registry = self.sessions.registry_or_broken();
        if registry.takes != Takes::Agents {
            return Err(APP_QUITS.to_string());
        }
        if let Some(start) = registry.starting.get_mut(&self.id) {
            start.program = ProgramOfStart::MayRun;
        }
        Ok(())
    }
}

impl Drop for Start<'_> {
    fn drop(&mut self) {
        self.sessions.registry_or_broken().starting.remove(&self.id);
        self.sessions.hold_over.notify_all();
    }
}

/// A runtime being removed, with its idle conversations; no new one starts until this drops.
#[must_use]
pub(crate) struct RuntimeOnHold<'a> {
    sessions: &'a AcpSessions,
    runtime_id: String,
    idle: Ending,
}

impl Drop for RuntimeOnHold<'_> {
    fn drop(&mut self) {
        self.sessions
            .registry_or_broken()
            .on_hold
            .remove(&self.runtime_id);
        self.sessions.hold_over.notify_all();
    }
}

impl RuntimeOnHold<'_> {
    pub(crate) fn has_idle_chats(&self) -> bool {
        !self.idle.is_empty()
    }

    /// Ends the idle conversations; each one's page then says it ended, and its transcript stays.
    pub(crate) fn end_idle_chats(&mut self) -> Result<(), String> {
        self.end_idle_chats_with(terminate_tree)
    }

    pub(super) fn end_idle_chats_with(
        &mut self,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        self.sessions
            .end_each(std::mem::take(&mut self.idle), terminate)
    }
}

impl AcpSessions {
    /// Counts a start from the moment it is asked for, long before its process runs. Waits while
    /// the runtime is being removed, so the start then finds what is left and says so.
    pub(crate) fn begin_start(&self, runtime_id: &str, folder: PathBuf) -> Start<'_> {
        let mut registry = self.once_not_held(runtime_id);
        let id = registry.next_start;
        registry.next_start += 1;
        registry.starting.insert(
            id,
            StartingChat {
                runtime_id: runtime_id.to_string(),
                folder,
                program: ProgramOfStart::NotYet,
            },
        );
        Start { sessions: self, id }
    }

    fn once_not_held(&self, runtime_id: &str) -> MutexGuard<'_, Registry> {
        self.hold_over
            .wait_while(self.registry_or_broken(), |registry| {
                registry.on_hold.contains(runtime_id)
            })
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// Refuses with the folder of a conversation of `runtime_id` that works, starts or waits for the
    /// person; nothing was ended then.
    pub(crate) fn hold_for_removal(&self, runtime_id: &str) -> Result<RuntimeOnHold<'_>, BusyChat> {
        let mut registry = self.once_not_held(runtime_id);
        if let Some(folder) = busy_folder(&registry, runtime_id) {
            return Err(BusyChat { folder });
        }
        let idle = Ending::each(
            registry
                .sessions
                .iter()
                .filter(|(_, handle)| handle.runtime_id == runtime_id)
                .map(|(id, handle)| (id.clone(), handle.key)),
        );
        registry.on_hold.insert(runtime_id.to_string());
        Ok(RuntimeOnHold {
            sessions: self,
            runtime_id: runtime_id.to_string(),
            idle,
        })
    }
}

fn busy_folder(registry: &Registry, runtime_id: &str) -> Option<PathBuf> {
    let starting = registry
        .starting
        .values()
        .filter(|start| start.runtime_id == runtime_id)
        .map(|start| &start.folder);
    let working = registry
        .sessions
        .values()
        .filter(|handle| handle.runtime_id == runtime_id && handle.exchange().is_busy())
        .map(|handle| &handle.vault_root);
    starting.chain(working).min().cloned()
}

#[cfg(test)]
mod tests;
