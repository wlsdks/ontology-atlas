use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use actor_kit::{Known, Lane, Pace, Source};
use atlas_contract::Why;
use machine_calls::processes::{KernelProcesses, Processes, Unlisted};
use tokio::runtime::Handle;

use crate::limits::{FIRST_REST, LONGEST_REST, READ_DEADLINE, SHARED_FOR, TABLE_KEPT_FOR};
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
}

/// The one owner of what Atlas knows of this computer. A clone asks the same owner.
#[derive(Clone)]
pub struct MachineFacts {
    processes: Arc<Lane<ProcessTable>>,
}

impl MachineFacts {
    pub fn of_this_computer(on: &Handle) -> Self {
        Self::of(on, KernelProcesses)
    }

    /// The facts of the computer `source` tells of.
    pub fn of<P: Processes + Clone + Send + 'static>(on: &Handle, source: P) -> Self {
        let pace = Pace {
            shared_for: SHARED_FOR,
            deadline: READ_DEADLINE,
            first_rest: FIRST_REST,
            longest_rest: LONGEST_REST,
            kept_for: TABLE_KEPT_FOR,
        };
        let processes = Lane::start(on, pace, move || TableOf(source.clone()));
        Self {
            processes: Arc::new(processes),
        }
    }

    /// The processes that run, waited for no longer than `limit`.
    pub async fn processes(&self, limit: Duration) -> Known<Arc<ProcessTable>> {
        self.processes.ask(limit).await
    }
}

struct TableOf<P>(P);

impl<P: Processes + Send + 'static> Source for TableOf<P> {
    type Reading = ProcessTable;

    fn read(&mut self) -> Result<ProcessTable, Why> {
        let Self(source) = self;
        let mut listing = listed_processes(source).map_err(why_unknown)?;
        let wanted = under_agents(&listing.processes);
        for fact in &mut listing.processes {
            if wanted.contains(&fact.pid) {
                fact.folder = source.working_folder(fact.pid);
            }
        }
        let logins = logins_above_agents(&listing.processes, source);
        Ok(ProcessTable { listing, logins })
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
