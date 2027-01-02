use std::collections::{HashMap, HashSet};
use std::future::ready;

use actor_kit::{Earlier, Source};
use atlas_contract::Why;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{Processes, Unlisted};

use crate::listing::{
    Listing, ProcessFacts, by_pid, listed_processes, self_and_ancestors, under_agents,
};

#[cfg(test)]
mod tests;

/// The person's own processes at one moment.
pub struct ProcessTable {
    /// Of its processes only an agent's command tree has its working folder, which is a path lookup
    /// in the kernel.
    pub listing: Listing,
    /// The parent of each `login` right above an agent's chain, which `listing` leaves out.
    pub logins: HashMap<u32, u32>,
    /// Those of an agent's command tree that started a session of their own.
    pub session_leaders: HashSet<u32>,
}

impl ProcessTable {
    /// The commands that `agent`, or an agent program under it, started and that still run. Claude Code
    /// and Codex start each command in a session of its own (`setsid`), and it stays their child when
    /// it outlives the turn; their MCP servers and helpers stay in the agent's session, so one that
    /// starts a session for itself is no child of an agent program.
    ///
    /// Told by the program that each command runs: the first below its shells, or the command itself where it
    /// is nothing but a shell. A program that `is_nobodys` is passed over with what is below it, and a command
    /// that runs nothing else is none.
    pub fn programs_of_commands(
        &self,
        agent: ProcessKey,
        is_nobodys: impl Fn(&ProcessFacts) -> bool,
    ) -> impl Iterator<Item = &ProcessFacts> {
        self.commands_of(agent)
            .filter_map(move |command| self.below_its_shells(command, &is_nobodys))
    }

    fn below_its_shells<'a>(
        &'a self,
        command: &'a ProcessFacts,
        is_nobodys: &impl Fn(&ProcessFacts) -> bool,
    ) -> Option<&'a ProcessFacts> {
        let mut level = vec![command];
        let mut runs_nobodys = false;
        // A child is listed under one parent, so no program is met twice.
        while !level.is_empty() {
            let (shells, programs): (Vec<_>, Vec<_>) = level
                .into_iter()
                .partition(|one| SHELLS.contains(&&*one.name));
            if let Some(program) = programs.iter().find(|one| !is_nobodys(one)) {
                return Some(program);
            }
            runs_nobodys |= !programs.is_empty();
            let is_below = |one: &&ProcessFacts| {
                shells
                    .iter()
                    .any(|above| above.pid == one.parent && above.pid != one.pid)
            };
            level = self.listing.processes.iter().filter(is_below).collect();
        }
        (!runs_nobodys).then_some(command)
    }

    /// Each such command by the process that leads its session, whatever it runs.
    pub fn commands_of(&self, agent: ProcessKey) -> impl Iterator<Item = &ProcessFacts> {
        let by_pid = self.listing.by_pid();
        let is_listed = self.listing.has(agent);
        self.listing.processes.iter().filter(move |process| {
            is_listed && {
                let parent = by_pid.get(&process.parent);
                let is_started_by_an_agent =
                    parent.is_some_and(|parent| parent.tool.is_some() || parent.pid == agent.pid());
                self.session_leaders.contains(&process.pid)
                    && process.tool.is_none()
                    && is_started_by_an_agent
                    && self_and_ancestors(process, &by_pid).any(|above| above.pid == agent.pid())
            }
        })
    }
}

/// The kernel names of the shells an agent runs a command in.
pub const SHELLS: [&str; 8] = ["zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "csh"];

pub(crate) struct TableOf<P>(pub(crate) P);

impl<P: Processes + Send + 'static> Source for TableOf<P> {
    type Reading = ProcessTable;
    type Needs = ();

    fn needs(&mut self) -> impl Future<Output = Result<(), Why>> + Send {
        ready(Ok(()))
    }

    fn read(&mut self, (): (), _: Option<Earlier<'_, ProcessTable>>) -> Result<ProcessTable, Why> {
        let Self(source) = self;
        let mut listing = listed_processes(source).map_err(why_unknown)?;
        let wanted = under_agents(&listing.processes);
        for fact in &mut listing.processes {
            if wanted.contains(&fact.pid) {
                fact.folder = source.working_folder(fact.pid);
            }
        }
        let logins = logins_above_agents(&listing.processes, source);
        let session_leaders = wanted
            .into_iter()
            .filter(|pid| source.leads_session(*pid))
            .collect();
        Ok(ProcessTable {
            listing,
            logins,
            session_leaders,
        })
    }
}

const fn why_unknown(why: Unlisted) -> Why {
    match why {
        Unlisted::NoSource => Why::NoSource,
        Unlisted::Refused => Why::Refused,
    }
}

fn logins_above_agents(facts: &[ProcessFacts], source: &impl Processes) -> HashMap<u32, u32> {
    let by_pid = by_pid(facts);
    let mut above: Vec<u32> = facts
        .iter()
        .filter(|fact| fact.tool.is_some())
        .filter_map(|agent| self_and_ancestors(agent, &by_pid).last())
        .map(|top| top.parent)
        .collect();
    above.sort_unstable();
    above.dedup();
    above
        .into_iter()
        .filter_map(|pid| Some((pid, source.login_parent(pid)?)))
        .collect()
}
