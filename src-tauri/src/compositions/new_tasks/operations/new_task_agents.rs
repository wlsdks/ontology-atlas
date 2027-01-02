use std::convert::Infallible;
use std::time::Duration;

use agent_programs::PLAIN_AGENTS;
use agent_talk::program::TellsItself;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};
use started_work::StartedWork;

pub(crate) struct NewTaskAgents;

#[wire(input)]
pub(crate) struct NewTaskAgentsInput {}

#[wire(output)]
pub(crate) struct NewTaskAgentsOutput {
    agents: Vec<AgentOfATask>,
}

/// An agent a task can have in place of Claude Code.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct AgentOfATask {
    /// What a start names it by.
    id: TaskAgentId,
    name: String,
    /// It says by itself as it ends and asks. Else the person looks.
    tells_by_itself: bool,
    /// As far as the usual folders tell. The person's shell has the last word at a start.
    is_here: bool,
    /// Its maker's own command that puts it on this computer.
    install: String,
    install_page: String,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TaskAgentId(String);

impl Operation for NewTaskAgents {
    const NAME: &'static str = "new_task_agents";
    const SUMMARY: &'static str =
        "The agents a new task can have in place of Claude Code, and which are on this computer.";
}

impl Fetch for NewTaskAgents {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = NewTaskAgentsInput;
    type Output = NewTaskAgentsOutput;
    type Failure = Infallible;
}

impl Fetches<NewTaskAgents> for StartedWork {
    fn fetch(
        &self,
        _: NewTaskAgentsInput,
        _: &Budget,
    ) -> Result<NewTaskAgentsOutput, Halt<Infallible>> {
        Ok(NewTaskAgentsOutput {
            agents: agents(agent_setup::detection::programs_of_the_person()),
        })
    }
}

fn agents(is_here: impl Fn(&str) -> bool) -> Vec<AgentOfATask> {
    let agents = PLAIN_AGENTS.iter().map(|agent| AgentOfATask {
        id: TaskAgentId(agent.id.into()),
        name: agent.name.into(),
        tells_by_itself: agent.tells == TellsItself::Whole,
        is_here: is_here(agent.command),
        install: agent.install.into(),
        install_page: agent.install_page.into(),
    });
    agents.collect()
}

#[cfg(test)]
#[path = "new_task_agents_tests.rs"]
mod tests;
