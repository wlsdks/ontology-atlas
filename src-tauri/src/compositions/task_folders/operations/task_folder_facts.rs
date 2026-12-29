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
    /// The folder may be cleared away. `for_good` is ignored by Git and in the project's own folder too.
    Folder {
        for_good: NamedPaths,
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
        let held = (self.needs.in_the_folder)(&of.folder);
        let uncommitted = held.as_ref().ok().map(|held| Uncommitted {
            files: u32::try_from(held.files.len()).unwrap_or(u32::MAX),
            named: first_of(&held.files),
        });
        let goes = match held.and_then(|_| (self.needs.what_goes)(&of.folder)) {
            Ok(for_good) => WhatGoes::Folder { for_good },
            Err(why) => WhatGoes::Nothing { why },
        };
        Ok(TaskFolderFactsOutput { uncommitted, goes })
    }
}

fn first_of(files: &[String]) -> NamedPaths {
    let more = files.len().saturating_sub(NAMED);
    NamedPaths {
        paths: files.iter().take(NAMED).cloned().collect(),
        more: u32::try_from(more).unwrap_or(u32::MAX),
    }
}
