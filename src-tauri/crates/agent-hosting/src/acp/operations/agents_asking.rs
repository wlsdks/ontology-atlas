use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};

use crate::acp::session::hosted_agents::HostedAgents;

pub(crate) struct AgentsAsking;

#[wire(input)]
pub(crate) struct AgentsAskingInput {
    /// The person's setting "Ask before every write".
    every_write: bool,
}

impl Operation for AgentsAsking {
    const NAME: &'static str = "agents_asking";
    const SUMMARY: &'static str = "Tells the app whether every write of an agent asks.";
}

impl Cue for AgentsAsking {
    const NEVER_WAITS: &'static str =
        "it reads the list of running agents, and each ends on a thread of its own";
    type Input = AgentsAskingInput;
    type Failure = Infallible;
}

/// The page asks for its own agents. One that a page left behind has nobody who would, so it ends.
impl Gives<AgentsAsking> for HostedAgents {
    fn give(&self, asked: AgentsAskingInput) -> Result<(), Infallible> {
        if asked.every_write {
            self.end_orphans();
        }
        Ok(())
    }
}
