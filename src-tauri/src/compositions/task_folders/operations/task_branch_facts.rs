use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{BranchStands, Reads, refused_as, task_of};

pub(crate) struct TaskBranchFacts;

#[wire(input)]
pub(crate) struct TaskBranchFactsInput {
    task: Text<36>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TaskBranchFactsOutput {
    branch: BranchGoes,
    /// Commits of a folder that was cleared away which no branch and no tag has: they are held for the task alone.
    held_only: u32,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum BranchGoes {
    /// It may be deleted, with so many commits that no other branch and no tag has.
    Goes {
        /// Its newest commit, which the press gives back.
        tip: String,
        only_here: u32,
        /// Atlas made it for the task. Else it is the person's own, or that is not known.
        is_made_here: bool,
    },
    /// Work is merged into it.
    Stays,
    /// Another checkout has it.
    Open {
        folder: String,
    },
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
        let of = self
            .work
            .task_branch(id)
            .map_err(|why| Halt::Refused(refused_as(&why)))?;
        let untold = |()| Halt::Refused(TaskFolderFailure::GitStopped);
        let stands = (self.needs.branch)(&of.main, &of.branch, &of.folder).map_err(untold)?;
        let held = of.tidied.as_ref();
        let held_only = held.map_or(Ok(0), |held| {
            (self.needs.on_no_branch)(&of.main, &held.head)
        });
        let count = |commits: usize| u32::try_from(commits).unwrap_or(u32::MAX);
        let branch = match stands {
            None => BranchGoes::Gone,
            Some(stands) if stands.is_base => BranchGoes::Stays,
            Some(BranchStands {
                open_in: Some(folder),
                ..
            }) => BranchGoes::Open {
                folder: folder.display().to_string(),
            },
            Some(stands) => BranchGoes::Goes {
                only_here: count(stands.only_here),
                tip: stands.at,
                is_made_here: of.is_made_here,
            },
        };
        Ok(TaskBranchFactsOutput {
            branch,
            held_only: count(held_only.map_err(untold)?),
        })
    }
}
