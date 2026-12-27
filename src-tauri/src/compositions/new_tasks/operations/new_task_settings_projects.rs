use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use started_work::StartedWork;

use super::new_task_settings::LONGEST_PATH;

pub(crate) struct NewTaskSettingsProjects;

#[wire(input)]
pub(crate) struct NewTaskSettingsProjectsInput {
    repository_paths: List<Text<LONGEST_PATH>, 1_000>,
}

#[wire(output)]
pub(crate) struct NewTaskSettingsProjectsOutput {
    /// Those of the asked that hold a value of their own, a damaged one included, as they were asked.
    /// Empty where the whole file is damaged.
    repository_paths: Vec<String>,
}

impl Operation for NewTaskSettingsProjects {
    const NAME: &'static str = "new_task_settings_projects";
    const SUMMARY: &'static str =
        "Which of the repositories that are named hold a setting of their own for new tasks.";
}

impl Fetch for NewTaskSettingsProjects {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = NewTaskSettingsProjectsInput;
    type Output = NewTaskSettingsProjectsOutput;
    type Failure = Infallible;

    fn subject(_: &NewTaskSettingsProjectsInput) -> Option<Subject> {
        None
    }
}

impl Fetches<NewTaskSettingsProjects> for StartedWork {
    fn fetch(
        &self,
        input: NewTaskSettingsProjectsInput,
        budget: &Budget,
    ) -> Result<NewTaskSettingsProjectsOutput, Halt<Infallible>> {
        let asked = input.repository_paths.as_slice().iter();
        let asked: Vec<&str> = asked.map(Text::as_str).collect();
        let with = self.with_new_task_settings(&asked, || budget.left().is_ok());
        let with = with.ok_or(Halt::Late)?.into_iter();
        Ok(NewTaskSettingsProjectsOutput {
            repository_paths: with.map(str::to_string).collect(),
        })
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "new_task_settings_projects_tests.rs"]
mod tests;
