use std::convert::Infallible;

use act_door::{Attached, Opens};
use atlas_contract::{Operation, Stream, wire};

use crate::compositions::waiting_agents::reads::Reads;

pub(crate) struct WaitingAgents;

#[wire(input)]
pub(crate) struct WaitingAgentsInput {}

/// Every repository of the folders the person chose, also where nobody waits: a folder belongs to the deepest
/// that holds it. Empty where nothing watches: without the menu bar item, with the session list switched
/// off, and on a system that has neither.
#[wire(output)]
#[derive(Clone, Default, PartialEq, Eq)]
pub(crate) struct WaitingAgentsNow {
    pub(crate) repositories: Vec<RepositoryWaits>,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RepositoryWaits {
    /// The checkouts of this repository, and the folders the person chose in it.
    pub(crate) folders: Vec<String>,
    /// The sessions that wait and that no question Atlas heard is of.
    pub(crate) sessions: u32,
    /// The started tasks whose question Atlas heard and whose session waits in the list too.
    pub(crate) tasks: Vec<String>,
}

impl Operation for WaitingAgents {
    const NAME: &'static str = "waiting_agents";
    const SUMMARY: &'static str = "How many Claude Code sessions wait for the person in each repository they chose, as the menu bar knows it.";
}

impl Stream for WaitingAgents {
    const NEVER_WAITS: &'static str = "it attaches to the one count in memory";
    type Input = WaitingAgentsInput;
    type Snapshot = WaitingAgentsNow;
    type Item = WaitingAgentsNow;
    type Failure = Infallible;

    fn fold(present: &mut WaitingAgentsNow, item: WaitingAgentsNow) {
        *present = item;
    }
}

impl Opens<WaitingAgents> for Reads {
    fn open(&self, _: WaitingAgentsInput) -> Result<Attached<WaitingAgents>, Infallible> {
        Ok(self.attach())
    }
}
