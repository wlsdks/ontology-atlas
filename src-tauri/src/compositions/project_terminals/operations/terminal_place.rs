use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use started_work::StartedWork;
use uuid::Uuid;

use super::project_start::StartCommand;

const LONGEST_ID: usize = 64;

pub(crate) struct TerminalPlace;

#[wire(input)]
pub(crate) struct TerminalPlaceInput {
    /// Of a task, or what `project_start` told of a project.
    id: Text<LONGEST_ID>,
}

#[wire(output)]
pub(crate) enum TerminalPlaceOutput {
    Read {
        /// Null without Git, or while no branch is checked out.
        branch: Option<String>,
        /// Of `package.json`, three at most.
        commands: Vec<StartCommand>,
        /// The ones of it that check the project, two at most.
        checks: Vec<StartCommand>,
    },
    /// No terminal can open there either, and the press for one says why.
    Unread {},
}

impl Operation for TerminalPlace {
    const NAME: &'static str = "terminal_place";
    const SUMMARY: &'static str =
        "What a press can start in the folder of a task or an opened project now, and its branch.";
}

impl Fetch for TerminalPlace {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = TerminalPlaceInput;
    type Output = TerminalPlaceOutput;
    type Failure = Infallible;

    fn subject(input: &TerminalPlaceInput) -> Option<Subject> {
        Some(Subject::of(input.id.as_str()))
    }
}

impl Fetches<TerminalPlace> for StartedWork {
    fn fetch(
        &self,
        input: TerminalPlaceInput,
        _: &Budget,
    ) -> Result<TerminalPlaceOutput, Halt<Infallible>> {
        let id = Uuid::parse_str(input.id.as_str()).ok();
        let place = id.and_then(|id| self.terminal_place(id).ok());
        Ok(place.map_or(TerminalPlaceOutput::Unread {}, |place| {
            TerminalPlaceOutput::Read {
                branch: place.branch,
                commands: place.commands.into_iter().map(Into::into).collect(),
                checks: place.checks.into_iter().map(Into::into).collect(),
            }
        }))
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "terminal_place_tests.rs"]
mod tests;
