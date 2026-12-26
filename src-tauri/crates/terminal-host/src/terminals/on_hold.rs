//! What a removal of an agent's program asks: which terminals run that agent, and that none starts meanwhile.

use std::path::PathBuf;
use std::sync::{Condvar, MutexGuard, PoisonError};

use machine_calls::processes::{KernelProcesses, Processes};

use super::{Held, Terminals};
use crate::Agent;

/// Until this drops, a terminal that is opened for the agent waits.
#[must_use]
pub struct StartsOnHold {
    terminals: Terminals,
    command: String,
}

impl Drop for StartsOnHold {
    fn drop(&mut self) {
        let mut held = self.terminals.held();
        held.on_hold.retain(|command| *command != self.command);
        self.terminals.may_start.notify_all();
    }
}

/// An agent that Atlas started and that has not left yet.
#[derive(Debug)]
pub struct AgentInTerminal {
    pub terminal: String,
    pub folder: PathBuf,
    pub stands: Agent,
    /// The program file of everything that runs in the terminal, the agent among it.
    pub programs: Vec<PathBuf>,
    /// Words of theirs stand in its input line, or something is open there that an end would close.
    pub has_the_person: bool,
}

impl Terminals {
    /// Waits for the terminals of this agent that are starting now.
    pub fn hold_starts_of(&self, command: &str) -> StartsOnHold {
        let is_waited_for = |held: &Held| {
            let starts = held.starting.contains(&Some(command));
            starts || held.on_hold.iter().any(|one| one == command)
        };
        let mut held = wait_while(&self.may_start, self.held(), is_waited_for);
        held.on_hold.push(command.to_owned());
        StartsOnHold {
            terminals: self.clone(),
            command: command.to_owned(),
        }
    }

    pub fn agents_called(&self, command: &str) -> Vec<AgentInTerminal> {
        let terminals = self.held().terminals.clone();
        let agents = terminals.into_iter().filter_map(|terminal| {
            if terminal.has_ended() || terminal.agent?.command() != command {
                return None;
            }
            let stands = terminal.carried.flow().agent()?;
            if matches!(stands, Agent::Left(_)) {
                return None;
            }
            let programs = self.programs_in(&terminal.id).into_iter();
            Some(AgentInTerminal {
                terminal: terminal.id.clone(),
                folder: terminal.folder.clone(),
                stands,
                programs: programs
                    .filter_map(|pid| KernelProcesses.executable(pid))
                    .collect(),
                has_the_person: terminal.has_the_person(),
            })
        });
        agents.collect()
    }

    pub(super) fn once_not_on_hold(&self, agent: Option<&str>) -> MutexGuard<'_, Held> {
        let is_on_hold =
            |held: &Held| agent.is_some_and(|agent| held.on_hold.iter().any(|one| one == agent));
        wait_while(&self.may_start, self.held(), is_on_hold)
    }
}

/// The end of the app ends every wait.
fn wait_while<'a>(
    may_start: &Condvar,
    held: MutexGuard<'a, Held>,
    is_waited_for: impl Fn(&Held) -> bool,
) -> MutexGuard<'a, Held> {
    may_start
        .wait_while(held, |held| !held.is_over && is_waited_for(held))
        .unwrap_or_else(PoisonError::into_inner)
}

impl Held {
    pub(super) fn has_started(&mut self, agent: Option<&'static str>) {
        if let Some(at) = self.starting.iter().position(|one| *one == agent) {
            self.starting.swap_remove(at);
        }
    }
}
