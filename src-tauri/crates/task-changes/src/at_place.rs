//! Which tasks change one place, asked before another begins there.

use std::cmp::Reverse;
use std::sync::Arc;

use atlas_contract::{Count, wire};

use crate::answer::{Extent, Landed, NotRead, TaskId};
use crate::read::{Changes, FileChange};

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskAtPlace {
    pub task: TaskId,
    /// Its files that lie in the place.
    pub files: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtPlace {
    /// The one with the most files there first.
    pub tasks: Vec<TaskAtPlace>,
    /// Tasks that could not be read, or not whole, and were not seen there. While there are any, nobody
    /// knows that no task is there.
    pub untold: Count,
}

type OfTask = (String, Result<Arc<Changes>, NotRead>);

/// `lies_there` says of each file, by the names it has and had, whether it is of the place; `None` when it
/// cannot say, and then nothing is told.
pub fn at_place(
    tasks: &[OfTask],
    lies_there: impl FnOnce(&[Vec<String>]) -> Option<Vec<bool>>,
) -> Option<AtPlace> {
    let changing: Vec<Vec<&FileChange>> = tasks
        .iter()
        .map(|(_, changes)| {
            changes
                .as_ref()
                .map_or_else(|_| Vec::new(), |of| changing(of))
        })
        .collect();
    let named: Vec<Vec<String>> = changing
        .iter()
        .flatten()
        .map(|file| file.names().map(str::to_string).collect())
        .collect();
    let mut there = lies_there(&named)?.into_iter();
    let mut found: Vec<(&str, usize)> = Vec::new();
    let mut untold = 0;
    for ((task, changes), files) in tasks.iter().zip(&changing) {
        let files = there.by_ref().take(files.len()).filter(|is| *is).count();
        if files > 0 {
            found.push((task, files));
        } else if may_be_there(changes) {
            untold += 1;
        }
    }
    found.sort_by_key(|(_, files)| Reverse(*files));
    let tasks = found.into_iter().map(|(task, files)| TaskAtPlace {
        task: TaskId(task.to_string()),
        files: Count::of(files as u64),
    });
    Some(AtPlace {
        tasks: tasks.collect(),
        untold: Count::of(untold),
    })
}

/// What the main branch does not have yet. Of a task that landed whole that is what waits for a commit.
fn changing(changes: &Changes) -> Vec<&FileChange> {
    let has_landed = changes.landed == Landed::Whole;
    let files = changes.files.iter();
    files
        .filter(|file| !(has_landed && file.is_committed))
        .collect()
}

fn may_be_there(changes: &Result<Arc<Changes>, NotRead>) -> bool {
    match changes {
        Ok(changes) => changes.names == Extent::AtLeast,
        Err(NotRead::NotMade | NotRead::Gone) => false,
        Err(_) => true,
    }
}
