use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use changed_file::{FileRead, LinesBy, Request, had_one_text, read};
use confined_files::is_same_folder;
use started_work::{Standing, TaskFolders};
use task_changes::{NotRead, Worktree};

use super::started_work_changes::{LONGEST_PATH, Unread};
use crate::compositions::work_changes::reads::Reads;

pub(crate) struct WorktreeFileCompare;

#[wire(input)]
pub(crate) struct WorktreeFileCompareInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The two worktrees. Only one that Git lists for that repository is read.
    here: Text<LONGEST_PATH>,
    there: Text<LONGEST_PATH>,
    /// From the top of the repository.
    path: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum WorktreeFileCompareOutput {
    Asked {
        here: Box<FileRead>,
        there: Box<FileRead>,
        /// Both began from one text of the file, so an old line number names one line in both.
        had_one_text: bool,
    },
    /// Git lists no such worktree of this repository.
    NoSuchWorktree,
    Unread {
        why: Unread,
    },
}

impl Operation for WorktreeFileCompare {
    const NAME: &'static str = "worktree_file_compare";
    const SUMMARY: &'static str = "What two worktrees of a repository each changed in one file, line by line, and whether they began from one text of it.";
}

impl Fetch for WorktreeFileCompare {
    const DEADLINE: Duration = Duration::from_secs(8);
    type Input = WorktreeFileCompareInput;
    type Output = WorktreeFileCompareOutput;
    type Failure = Infallible;

    fn subject(input: &WorktreeFileCompareInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<WorktreeFileCompare> for Reads {
    fn fetch(
        &self,
        input: WorktreeFileCompareInput,
        budget: &Budget,
    ) -> Result<WorktreeFileCompareOutput, Halt<Infallible>> {
        let last_moment = Instant::now() + budget.left()?;
        let output = hardened_git::ending_by(Some(last_moment), || self.compare(&input, budget));
        // A run cut short says less than Git would.
        budget.left()?;
        output
    }
}

impl Reads {
    fn compare(
        &self,
        input: &WorktreeFileCompareInput,
        budget: &Budget,
    ) -> Result<WorktreeFileCompareOutput, Halt<Infallible>> {
        let asked = Path::new(input.repository_path.as_str());
        let repository = match self.work.task_folders(asked) {
            Ok(repository) => repository,
            Err(why) => return Ok(WorktreeFileCompareOutput::Unread { why: why.into() }),
        };
        let listed = |claim: &str| listed_worktree(&repository, Path::new(claim));
        let (Some(here), Some(there)) = (listed(input.here.as_str()), listed(input.there.as_str()))
        else {
            return Ok(WorktreeFileCompareOutput::NoSuchWorktree);
        };
        let environment = (self.environment)();
        let request = |worktree| {
            Ok::<_, Halt<Infallible>>(Request {
                environment: &environment,
                shared: &repository.shared,
                main_line: &repository.main_line,
                worktree,
                path: input.path.as_str(),
                secret: self.secret,
                is_picture: &self.is_picture,
                lines_by: LinesBy::Merge,
                time: budget.left()?,
            })
        };
        let (here, there) = (side_of(&request(&here)?), side_of(&request(&there)?));
        let had_one_text = match (&here, &there) {
            (FileRead::Read { file: one }, FileRead::Read { file: other }) => {
                let worktree = Worktree::at(asked.to_path_buf());
                had_one_text(&request(&worktree)?, one, other)
            }
            _ => false,
        };
        Ok(WorktreeFileCompareOutput::Asked {
            here: Box::new(here),
            there: Box::new(there),
            had_one_text,
        })
    }
}

/// Git lists a worktree until somebody prunes it, also once its folder is gone.
fn side_of(request: &Request<'_>) -> FileRead {
    match request.worktree.folder.try_exists() {
        Ok(false) => FileRead::NotRead { why: NotRead::Gone },
        _ => read(request),
    }
}

/// The folder as Git spells it, and where its branch began when a task says so.
fn listed_worktree(repository: &TaskFolders, claim: &Path) -> Option<Worktree> {
    let mut worktrees = repository.worktrees.iter();
    let folder: &PathBuf = worktrees.find(|one| is_same_folder(one, claim))?;
    let began_at = repository.tasks.iter().find_map(|task| match &task.stands {
        Standing::At {
            folder: own,
            began_at,
        } if is_same_folder(own, folder) => began_at.clone(),
        _ => None,
    });
    Some(Worktree {
        began_at,
        ..Worktree::at(folder.clone())
    })
}

#[cfg(all(test, unix))]
#[path = "worktree_file_compare_tests.rs"]
mod tests;
