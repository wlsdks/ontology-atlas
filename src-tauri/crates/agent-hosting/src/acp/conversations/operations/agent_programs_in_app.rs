use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::acp::conversations::Conversations;

pub(crate) struct AgentProgramsInApp;

#[wire(input)]
pub(crate) struct AgentProgramsInAppInput {}

#[wire(output)]
pub(crate) struct ProgramsInApp {
    /// As the registry of the protocol names them.
    programs: Vec<String>,
}

impl Operation for AgentProgramsInApp {
    const NAME: &'static str = "agent_programs_in_app";
    const SUMMARY: &'static str =
        "The agent programs whose conversations the app holds, and not the page.";
}

impl Fetch for AgentProgramsInApp {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = AgentProgramsInAppInput;
    type Output = ProgramsInApp;
    type Failure = Infallible;
}

impl Fetches<AgentProgramsInApp> for Conversations {
    fn fetch(
        &self,
        _: AgentProgramsInAppInput,
        _: &Budget,
    ) -> Result<ProgramsInApp, Halt<Infallible>> {
        Ok(ProgramsInApp {
            programs: self.programs_in_app(),
        })
    }
}
