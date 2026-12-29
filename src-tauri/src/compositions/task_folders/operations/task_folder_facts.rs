use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{
    NamedPaths, Reads, WhyItStays, refused_as, task_of,
};

const NAMED: usize = 3;

pub(crate) struct TaskFolderFacts;

#[wire(input)]
pub(crate) struct TaskFolderFactsInput {
    task: Text<36>,
}

/// Of a folder that stands. One that was cleared away is told by its task.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TaskFolderFactsOutput {
    /// Changed and new files. Null where Git could not hold them, or did not say.
    uncommitted: Option<Uncommitted>,
    goes: WhatGoes,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Uncommitted {
    files: u32,
    named: NamedPaths,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum WhatGoes {
    /// The folder may be cleared away. So many files that Git ignores are held too.
    Folder {
        ignored: u32,
    },
    Nothing {
        why: WhyItStays,
    },
}

impl Operation for TaskFolderFacts {
    const NAME: &'static str = "task_folder_facts";
    const SUMMARY: &'static str =
        "What clearing the folder of one task away would hold and what would go, or why it stays.";
}

impl Fetch for TaskFolderFacts {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TaskFolderFactsInput;
    type Output = TaskFolderFactsOutput;
    type Failure = TaskFolderFailure;

    fn subject(input: &TaskFolderFactsInput) -> Option<Subject> {
        Some(Subject::of(input.task.as_str()))
    }
}

impl Fetches<TaskFolderFacts> for Reads {
    fn fetch(
        &self,
        input: TaskFolderFactsInput,
        _: &Budget,
    ) -> Result<TaskFolderFactsOutput, Halt<TaskFolderFailure>> {
        let refused = |why: TaskFolderFailure| Halt::Refused(why);
        let id = task_of(input.task.as_str()).map_err(refused)?;
        let of = self
            .work
            .task_worktree(id)
            .map_err(|why| refused(refused_as(&why)))?;
        if !of.is_there {
            return Err(refused(TaskFolderFailure::NotThere));
        }
        let (uncommitted, goes) = match self.in_the_folder(&of.folder) {
            Ok(held) => (
                Some(Uncommitted::of(&held.files)),
                WhatGoes::Folder {
                    ignored: count(held.ignored.len()),
                },
            ),
            Err(why) => {
                // The files that are not in the way of anything are told all the same.
                let held = (self.needs.in_the_folder)(&of.folder).ok();
                (
                    held.map(|held| Uncommitted::of(&held.files)),
                    WhatGoes::Nothing { why },
                )
            }
        };
        Ok(TaskFolderFactsOutput { uncommitted, goes })
    }
}

impl Uncommitted {
    fn of(files: &[String]) -> Self {
        Self {
            files: count(files.len()),
            named: NamedPaths {
                paths: files.iter().take(NAMED).cloned().collect(),
                more: count(files.len().saturating_sub(NAMED)),
            },
        }
    }
}

fn count(files: usize) -> u32 {
    u32::try_from(files).unwrap_or(u32::MAX)
}
