use std::collections::HashMap;
use std::future::ready;

use actor_kit::{Earlier, Source};
use atlas_contract::Why;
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
}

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
