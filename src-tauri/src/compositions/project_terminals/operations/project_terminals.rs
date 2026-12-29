use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};
use started_work::StartedWork;

pub(crate) struct ProjectTerminals;

#[wire(input)]
pub(crate) struct ProjectTerminalsInput {}

#[wire(output)]
pub(crate) struct ProjectTerminalsOutput {
    terminals: Vec<RunsThere>,
}

#[wire(output)]
pub(crate) struct RunsThere {
    terminal: String,
    /// By their numbers, as the list of sessions names an agent.
    programs: Vec<u32>,
}

impl Operation for ProjectTerminals {
    const NAME: &'static str = "project_terminals";
    const SUMMARY: &'static str =
        "The terminals in the projects' own folders, with the programs that run in each.";
}

impl Fetch for ProjectTerminals {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = ProjectTerminalsInput;
    type Output = ProjectTerminalsOutput;
    type Failure = Infallible;
}

impl Fetches<ProjectTerminals> for StartedWork {
    fn fetch(
        &self,
        _: ProjectTerminalsInput,
        _: &Budget,
    ) -> Result<ProjectTerminalsOutput, Halt<Infallible>> {
        let there = self.project_terminals().into_iter();
        let terminals = there.map(|one| RunsThere {
            terminal: one.terminal,
            programs: one.programs,
        });
        Ok(ProjectTerminalsOutput {
            terminals: terminals.collect(),
        })
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "project_terminals_tests.rs"]
mod tests;
