use std::cell::Cell;
use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Late, Operation, Subject, Text, wire};
use folder_answers::evidence::Placing;
use started_work::{Refusal, Standing, TaskFolder};
use task_changes::{
    Asked, Limits, NotRead, Outcome, PlaceOf, Request, TaskChanges, Worktree, read, told,
};

use crate::compositions::work_changes::reads::{Reads, locked};

pub(crate) struct StartedWorkChanges;

pub(super) const LONGEST_PATH: usize = 4096;
/// How long Git may read of the deadline; the map's answer comes after it.
const GIT_READS: Duration = Duration::from_secs(15);

#[wire(input)]
pub(crate) struct StartedWorkChangesInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The open folder that says what each file belongs to; without one there are folders alone.
    map: Option<AskedMap>,
}

/// The folder the window holds, as the page knows it.
#[wire(input)]
pub(crate) struct AskedMap {
    pub(crate) open_id: u32,
    pub(crate) revision: u32,
    /// The page's count of the times it had Git read again.
    pub(crate) look: u32,
}

#[wire(output)]
pub(crate) enum StartedWorkChangesOutput {
    Read {
        /// Those on the list, the first started first.
        tasks: Vec<TaskChanges>,
        map: MapRead,
    },
    Unread {
        why: Unread,
    },
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum MapRead {
    Read,
    NotAsked,
    /// The folder moved on since, or could not be read, so every file stands in its folder. Asked with
    /// its newest revision it may answer.
    Unread,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Unread {
    /// Atlas starts no work on this system.
    NotSupportedHere,
    NotGranted,
    /// The folder is in no repository of its own, or Git did not answer about it.
    NoRepository,
}

impl Operation for StartedWorkChanges {
    const NAME: &'static str = "started_work_changes";
    const SUMMARY: &'static str = "Which files each started task of a repository changed, and which other task changes the same part.";
}

impl Fetch for StartedWorkChanges {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = StartedWorkChangesInput;
    type Output = StartedWorkChangesOutput;
    type Failure = Infallible;

    fn subject(input: &StartedWorkChangesInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<StartedWorkChanges> for Reads {
    fn fetch(
        &self,
        input: StartedWorkChangesInput,
        budget: &Budget,
    ) -> Result<StartedWorkChangesOutput, Halt<Infallible>> {
        let asked = Path::new(input.repository_path.as_str());
        let (top, outcome) = match self.changes_of(asked, budget)? {
            Ok(read) => read,
            Err(why) => return Ok(StartedWorkChangesOutput::Unread { why }),
        };
        let map = Cell::new(MapRead::NotAsked);
        let tasks = told(&outcome.tasks, |files| {
            let Some(asked) = &input.map else {
                return Vec::new();
            };
            let whole = |name: &String| format!("{}/{name}", top.display());
            let files: Vec<Vec<String>> = files
                .iter()
                .map(|names| names.iter().map(whole).collect())
                .collect();
            let placed = (self.places)(asked, &files);
            map.set(placed.as_ref().map_or(MapRead::Unread, |_| MapRead::Read));
            let placed = placed.into_iter().flatten();
            placed.map(place_of).collect()
        });
        Ok(StartedWorkChangesOutput::Read {
            tasks,
            map: map.get(),
        })
    }
}

impl Reads {
    /// The top of the repository `asked` is in, and what each of its tasks changed.
    pub(super) fn changes_of(
        &self,
        asked: &Path,
        budget: &Budget,
    ) -> Result<Result<(PathBuf, Outcome), Unread>, Late> {
        let repository = match self.work.task_folders(asked) {
            Ok(repository) => repository,
            Err(why) => return Ok(Err(why.into())),
        };
        let tasks: Vec<Asked> = repository.tasks.into_iter().map(asked_of).collect();
        let kept = self.kept_of(&repository.shared);
        let mut kept = locked(&kept);
        let request = Request {
            environment: (self.environment)(),
            shared: &repository.shared,
            main_line: &repository.main_line,
            tasks: &tasks,
            holds_secret: self.secret.of_the_list,
            limits: Limits {
                whole_question: budget.share(GIT_READS).left()?,
                ..Limits::default()
            },
        };
        let outcome = read(&request, &mut kept);
        Ok(Ok((repository.top, outcome)))
    }
}

pub(super) fn asked_of(task: TaskFolder) -> Asked {
    Asked {
        task: task.id.to_string(),
        worktree: match task.stands {
            Standing::At { folder, began_at } => Ok(Worktree {
                folder,
                began_at,
                counted_from: None,
            }),
            Standing::NotMade => Err(NotRead::NotMade),
            Standing::Gone => Err(NotRead::Gone),
            Standing::Unknown => Err(NotRead::Unreadable),
        },
    }
}

fn place_of(placing: Placing) -> Option<PlaceOf> {
    match placing {
        Placing::Concept { concept, note } => Some(PlaceOf::Concept { concept, note }),
        Placing::ModuleOf {
            concept,
            note,
            folder,
        } => Some(PlaceOf::ModuleOf {
            concept,
            note,
            folder,
        }),
        Placing::Nowhere | Placing::OutsideCode => None,
    }
}

impl From<Refusal> for Unread {
    fn from(why: Refusal) -> Self {
        match why {
            Refusal::NotSupportedHere => Self::NotSupportedHere,
            Refusal::NotGranted => Self::NotGranted,
            _ => Self::NoRepository,
        }
    }
}

#[cfg(test)]
#[path = "started_work_changes_tests.rs"]
mod tests;
