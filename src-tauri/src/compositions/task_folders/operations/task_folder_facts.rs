use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use started_work::Refusal;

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

/// Of a folder that stands, also while an agent or a terminal of the task is open in it. One that was cleared away is told by its task.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TaskFolderFactsOutput {
    /// Changed and new files. Null where Git could not hold them, or did not say.
    uncommitted: Option<CountedFiles>,
    goes: WhatGoes,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct CountedFiles {
    files: u32,
    named: NamedPaths,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum WhatGoes {
    /// The folder may be cleared away. The files that Git ignores are held too.
    Folder {
        ignored: CountedFiles,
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
        let (of, is_used) = match self.work.task_worktree(id) {
            Err(Refusal::AgentRuns | Refusal::TerminalsRun) => {
                (self.work.task_worktree_in_use(id), true)
            }
            rests => (rests, false),
        };
        let of = of.map_err(|why| refused(refused_as(&why)))?;
        if !of.is_there {
            return Err(refused(TaskFolderFailure::NotThere));
        }
        let held = if is_used {
            self.in_the_used_folder(&of.folder)
        } else {
            self.in_the_folder(&of.folder)
        };
        let (uncommitted, goes) = match held {
            Ok(held) => (
                Some(CountedFiles::of(&held.files)),
                WhatGoes::Folder {
                    ignored: CountedFiles::of(&held.ignored),
                },
            ),
            Err(why) => {
                // The files that are not in the way of anything are told all the same.
                let held = (self.needs.in_the_folder)(&of.folder).ok();
                (
                    held.map(|held| CountedFiles::of(&held.files)),
                    WhatGoes::Nothing { why },
                )
            }
        };
        Ok(TaskFolderFactsOutput { uncommitted, goes })
    }
}

impl CountedFiles {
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
