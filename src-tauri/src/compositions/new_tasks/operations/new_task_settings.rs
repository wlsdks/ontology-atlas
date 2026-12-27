use std::convert::Infallible;
use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use started_work::{NewTaskChoices, Refusal, StartedWork};

/// A path is no longer on any system Atlas runs on.
pub(super) const LONGEST_PATH: usize = 4096;

pub(crate) struct NewTaskSettings;

#[wire(input)]
pub(crate) struct NewTaskSettingsInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
pub(crate) enum NewTaskSettingsOutput {
    Read { settings: Box<NewTaskChoices> },
    Unread { why: NoNewTasks },
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NoNewTasks {
    /// Atlas starts no work on this system.
    NotSupportedHere,
    NotGranted,
    /// The folder is in no repository of its own, or Git did not answer about it.
    NoRepository,
}

impl Operation for NewTaskSettings {
    const NAME: &'static str = "new_task_settings";
    const SUMMARY: &'static str =
        "What the new tasks of a repository start with, and what they can start with.";
}

impl Fetch for NewTaskSettings {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = NewTaskSettingsInput;
    type Output = NewTaskSettingsOutput;
    type Failure = Infallible;

    fn subject(input: &NewTaskSettingsInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<NewTaskSettings> for StartedWork {
    fn fetch(
        &self,
        input: NewTaskSettingsInput,
        _: &Budget,
    ) -> Result<NewTaskSettingsOutput, Halt<Infallible>> {
        let asked = Path::new(input.repository_path.as_str());
        Ok(match self.new_task_settings(asked) {
            Ok(settings) => NewTaskSettingsOutput::Read {
                settings: Box::new(settings),
            },
            Err(why) => NewTaskSettingsOutput::Unread { why: why.into() },
        })
    }
}

impl From<Refusal> for NoNewTasks {
    fn from(why: Refusal) -> Self {
        match why {
            Refusal::NotSupportedHere => Self::NotSupportedHere,
            Refusal::NotGranted => Self::NotGranted,
            _ => Self::NoRepository,
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "new_task_settings_tests.rs"]
mod tests;
