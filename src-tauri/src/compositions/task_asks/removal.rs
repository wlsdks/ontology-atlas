//! The agents in terminals that run on a program Atlas installed and is about to delete. One on the
//! person's own program of that name goes on.

use std::path::PathBuf;

use terminal_host::{Agent, StartsOnHold, Terminals};

use super::reads::Reads;

/// Those with nothing to do, and that no agent of that name starts until this drops.
#[must_use]
pub(crate) struct AgentsOnHold {
    reads: Reads,
    idle: Vec<String>,
    _starts: StartsOnHold,
}

impl Reads {
    /// `Err` with the folder of an agent that starts, works or waits for the person. Nothing ended then.
    /// `installed` are the folders of the program.
    pub(crate) fn hold_agents_on(
        &self,
        terminals: &Terminals,
        command: &str,
        installed: &[PathBuf],
    ) -> Result<AgentsOnHold, PathBuf> {
        let mut on_hold = AgentsOnHold {
            reads: self.clone(),
            idle: Vec::new(),
            _starts: terminals.hold_starts_of(command),
        };
        let mut busy = Vec::new();
        for agent in terminals.agents_called(command) {
            let is_installed = |file: &PathBuf| installed.iter().any(|one| file.starts_with(one));
            let runs_on_it = agent.programs.iter().any(is_installed);
            // What it will run on shows only once it runs.
            let starts = agent.stands == Agent::Starting;
            if !starts && !runs_on_it {
                continue;
            }
            if !starts && !agent.has_the_person && self.talks.begins_to_leave(&agent.terminal) {
                on_hold.idle.push(agent.terminal);
            } else {
                busy.push(agent.folder);
            }
        }
        match busy.into_iter().min() {
            Some(folder) => Err(folder),
            None => Ok(on_hold),
        }
    }
}

impl AgentsOnHold {
    pub(crate) const fn has_idle_agents(&self) -> bool {
        !self.idle.is_empty()
    }

    /// `Err` where one still runs after a few seconds.
    pub(crate) fn end_idle_agents(&mut self) -> Result<(), String> {
        // Each is told to end, even after one that did not.
        let work = &self.reads.work;
        self.idle
            .retain(|terminal| !work.end_agent_of_a_panel(terminal));
        if self.idle.is_empty() {
            Ok(())
        } else {
            Err("terminal-agent-still-runs".to_owned())
        }
    }
}

impl Drop for AgentsOnHold {
    fn drop(&mut self) {
        for terminal in &self.idle {
            self.reads.talks.stays(terminal);
        }
    }
}
