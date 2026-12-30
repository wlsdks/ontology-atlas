use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{Reads, refused_as, task_of};

pub(crate) struct TaskBranchFacts;

#[wire(input)]
pub(crate) struct TaskBranchFactsInput {
    task: Text<36>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TaskBranchFactsOutput {
    /// It may be deleted, with so many commits that no other branch and no tag has.
    Goes { only_here: u32 },
    /// Work is merged into it.
    Stays,
    Gone,
}

impl Operation for TaskBranchFacts {
    const NAME: &'static str = "task_branch_facts";
    const SUMMARY: &'static str =
        "Whether the branch of one task may be deleted, and how many commits only it has.";
}

impl Fetch for TaskBranchFacts {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TaskBranchFactsInput;
    type Output = TaskBranchFactsOutput;
    type Failure = TaskFolderFailure;

    fn subject(input: &TaskBranchFactsInput) -> Option<Subject> {
        Some(Subject::of(input.task.as_str()))
    }
}

impl Fetches<TaskBranchFacts> for Reads {
    fn fetch(
        &self,
        input: TaskBranchFactsInput,
        _: &Budget,
    ) -> Result<TaskBranchFactsOutput, Halt<TaskFolderFailure>> {
        let id = task_of(input.task.as_str()).map_err(Halt::Refused)?;
        // An agent may still run there: the question that names these comes before its end.
        let (main, branch) = self
            .work
            .task_branch(id)
            .map_err(|why| Halt::Refused(refused_as(&why)))?;
        let stands = (self.needs.branch)(&main, &branch)
            .map_err(|()| Halt::Refused(TaskFolderFailure::GitStopped))?;
        Ok(match stands {
            None => TaskBranchFactsOutput::Gone,
            Some(stands) if stands.is_base => TaskBranchFactsOutput::Stays,
            Some(stands) => TaskBranchFactsOutput::Goes {
                only_here: u32::try_from(stands.only_here).unwrap_or(u32::MAX),
            },
        })
    }
}
