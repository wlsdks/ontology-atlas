use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use turn_engine::Asking;

use crate::acp::conversations::Conversations;

pub(crate) struct AgentsAsking;

#[wire(input)]
pub(crate) struct AgentsAskingInput {
    /// The person's setting "Ask before every write".
    every_write: bool,
}

impl Operation for AgentsAsking {
    const NAME: &'static str = "agents_asking";
    const SUMMARY: &'static str =
        "Tells the conversations the app holds whether every write of an agent asks.";
}

/// The setting is the page's, which keeps it. Until it is told, every write asks.
impl Cue for AgentsAsking {
    const NEVER_WAITS: &'static str = "it writes one cell in memory for each conversation";
    type Input = AgentsAskingInput;
    type Failure = Infallible;
}

impl Gives<AgentsAsking> for Conversations {
    fn give(&self, asked: AgentsAskingInput) -> Result<(), Infallible> {
        self.ask(if asked.every_write {
            Asking::EveryWrite
        } else {
            Asking::ByTheRule
        });
        self.end_each_that_keeps_an_allow();
        Ok(())
    }
}
