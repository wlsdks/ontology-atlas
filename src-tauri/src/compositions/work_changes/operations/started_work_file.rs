use std::convert::Infallible;
use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use changed_file::{FileRead, LinesBy, Request, read};
use task_changes::NotRead;

use super::started_work_changes::{LONGEST_PATH, Unread, asked_of};
use crate::compositions::work_changes::reads::Reads;

pub(crate) struct StartedWorkFile;

const LONGEST_ID: usize = 64;

#[wire(input)]
pub(crate) struct StartedWorkFileInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The id the task has in the list of started work.
    task: Text<LONGEST_ID>,
    /// As `started_work_changes` gave it, from the top of the repository.
    path: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum StartedWorkFileOutput {
    Asked {
        answer: FileRead,
    },
    /// No such task is on the list of this repository.
    NoSuchTask,
    Unread {
        why: Unread,
    },
}

impl Operation for StartedWorkFile {
    const NAME: &'static str = "started_work_file";
    const SUMMARY: &'static str =
        "What a started task changed in one file, line by line, or why its text is not shown.";
}

impl Fetch for StartedWorkFile {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = StartedWorkFileInput;
    type Output = StartedWorkFileOutput;
    type Failure = Infallible;

    fn subject(input: &StartedWorkFileInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<StartedWorkFile> for Reads {
    fn fetch(
        &self,
        input: StartedWorkFileInput,
        budget: &Budget,
    ) -> Result<StartedWorkFileOutput, Halt<Infallible>> {
        let last_moment = Instant::now() + budget.left()?;
        let output = hardened_git::ending_by(Some(last_moment), || self.read_file(&input, budget));
        // A run cut short says less than Git would.
        budget.left()?;
        output
    }
}

impl Reads {
    fn read_file(
        &self,
        input: &StartedWorkFileInput,
        budget: &Budget,
    ) -> Result<StartedWorkFileOutput, Halt<Infallible>> {
        let asked = Path::new(input.repository_path.as_str());
        let repository = match self.work.task_folders(asked) {
            Ok(repository) => repository,
            Err(why) => return Ok(StartedWorkFileOutput::Unread { why: why.into() }),
        };
        let mut tasks = repository.tasks.into_iter().map(asked_of);
        let Some(task) = tasks.find(|task| task.task == input.task.as_str()) else {
            return Ok(StartedWorkFileOutput::NoSuchTask);
        };
        let not_read = |why: NotRead| FileRead::NotRead { why };
        let answer = match &task.worktree {
            Err(why) => not_read(*why),
            Ok(worktree) => read(&Request {
                environment: &(self.environment)(),
                shared: &repository.shared,
                main_line: &repository.main_line,
                worktree,
                path: input.path.as_str(),
                secret: self.secret,
                is_picture: &self.is_picture,
                lines_by: LinesBy::Diff,
                time: budget.left()?,
            }),
        };
        Ok(StartedWorkFileOutput::Asked { answer })
    }
}

#[cfg(all(test, unix))]
#[path = "started_work_file_tests.rs"]
pub(super) mod tests;
