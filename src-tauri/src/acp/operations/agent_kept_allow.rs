use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};

use crate::acp::session::hosted_agents::HostedAgents;

const LONGEST_NAME: usize = 8_192;

pub(crate) struct AgentKeptAllow;

#[wire(input)]
pub(crate) struct AgentKeptAllowInput {
    session_id: Text<LONGEST_NAME>,
}

/// What the page hears of the allows a file keeps: never which they are.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum KeptAllow {
    /// Whatever a file keeps, the program was told to ask about.
    None,
    /// By one of them, or by one in a file that cannot be read, the program may write without a question
    /// until it ends.
    GoesUnasked,
}

impl Operation for AgentKeptAllow {
    const NAME: &'static str = "agent_kept_allow";
    const SUMMARY: &'static str =
        "Whether a hosted agent would write unasked by an allow that a file keeps.";
}

impl Fetch for AgentKeptAllow {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = AgentKeptAllowInput;
    type Output = KeptAllow;
    type Failure = Infallible;
}

impl Fetches<AgentKeptAllow> for HostedAgents {
    fn fetch(&self, asked: AgentKeptAllowInput, _: &Budget) -> Result<KeptAllow, Halt<Infallible>> {
        Ok(if self.keeps_an_allow(asked.session_id.as_str()) {
            KeptAllow::GoesUnasked
        } else {
            KeptAllow::None
        })
    }
}
