//! Where the tasks of one repository stand now, for whoever reads what they changed.

use std::path::{Path, PathBuf};

use confined_files::is_same_folder;
use uuid::Uuid;

use super::{StartedWork, Task};
use crate::answers::{Phase, Place, Refusal};
use crate::git::ListedFolder;
use crate::place::{is_same_place, seen_in};
use crate::project::Checkout;
use crate::terminals;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskFolders {
    /// The top of the checkout that was asked about.
    pub top: PathBuf,
    /// The Git folder that every worktree of the repository shares.
    pub shared: PathBuf,
    /// The full names of the branch work is measured from: as last fetched, and here.
    pub main_line: Vec<String>,
    /// The first started first.
    pub tasks: Vec<TaskFolder>,
    /// Every checkout with files that Git lists for the repository.
    pub worktrees: Vec<PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskFolder {
    pub id: Uuid,
    pub stands: Standing,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Standing {
    /// Its folder is being made, or its start failed or was cut off before Git had written the files.
    NotMade,
    Gone,
    /// Git or the disk does not say, or something else stands in its place.
    Unknown,
    At {
        folder: PathBuf,
        /// Where the branch began, as long as Git or this run of Atlas knows.
        began_at: Option<String>,
    },
}

/// What of a task says where it stands.
struct Known {
    id: Uuid,
    phase: Phase,
    folder: PathBuf,
    branch: String,
    commit: Option<String>,
}

impl StartedWork {
    /// The tasks of the repository `asked` is in that are on the list. It runs Git a few times, and
    /// nothing in the folder of a task.
    pub fn task_folders(&self, asked: &Path) -> Result<TaskFolders, Refusal> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.bring_back();
        let checkout = Checkout::granted(asked, &self.settings)?;
        let known: Vec<Known> = {
            let held = self.held();
            let tasks = held.tasks.iter().filter(|task| is_of(task, &checkout));
            tasks.map(Known::of).collect()
        };
        let base = (self.settings.base_line)(&|args| checkout.git.text(args));
        let mut main_line: Vec<String> = Vec::new();
        let here = |branch: &str| format!("refs/heads/{branch}");
        if let Some(base) = base {
            let here = here(&base.branch);
            main_line.push(base.reference);
            if !main_line.contains(&here) {
                main_line.push(here);
            }
        } else if checkout
            .git
            .text(&["remote"])
            .is_some_and(|all| all.trim().is_empty())
        {
            // Without a remote no name but that of the main checkout's branch says where work goes.
            let main = checkout.folders.first().filter(|one| !one.is_bare);
            main_line.extend(main.and_then(|one| one.branch.as_deref()).map(here));
        }
        let tasks = known.into_iter().map(|task| TaskFolder {
            id: task.id,
            stands: task.stands(&checkout),
        });
        let with_files = |one: &&ListedFolder| !one.is_bare && !one.is_unfinished;
        let worktrees = checkout.folders.iter().filter(with_files);
        Ok(TaskFolders {
            tasks: tasks.collect(),
            worktrees: worktrees.map(|one| one.path.clone()).collect(),
            main_line,
            top: checkout.top.clone(),
            shared: checkout.shared().to_path_buf(),
        })
    }
}

/// A task of an earlier run is known by the checkout it was started through, and once that is gone by
/// its own folder.
fn is_of(task: &Task, checkout: &Checkout) -> bool {
    let mut folders = checkout.folders.iter();
    is_same_folder(&task.shared, checkout.shared())
        || is_same_folder(&task.repository, &checkout.top)
        || folders.any(|one| {
            is_same_folder(&one.path, &task.repository) || is_same_place(&one.path, &task.folder)
        })
}

impl Known {
    fn of(task: &Task) -> Self {
        Self {
            id: task.id,
            phase: task.phase.clone(),
            folder: task.folder.clone(),
            branch: task.branch.clone(),
            commit: task.commit.clone(),
        }
    }

    fn stands(self, checkout: &Checkout) -> Standing {
        if self.phase != Phase::Ready {
            return Standing::NotMade;
        }
        let seen = seen_in(checkout, &self.folder, &self.branch);
        let folder = match seen.place {
            Place::There => seen.own_path.unwrap_or(self.folder),
            // Its files are read where they are now, though Claude Code cannot go on there.
            Place::Moved { to } => match seen_in(checkout, &to, &self.branch).place {
                Place::There => to,
                Place::Unfinished => return Standing::NotMade,
                _ => return Standing::Unknown,
            },
            Place::Gone { .. } => return Standing::Gone,
            Place::Unfinished => return Standing::NotMade,
            Place::NotItsCheckout
            | Place::Unknown
            | Place::RepositoryNotFound
            | Place::NotGranted => return Standing::Unknown,
        };
        Standing::At {
            folder,
            began_at: self
                .commit
                .or_else(|| checkout.git.first_commit_of(&self.branch)),
        }
    }
}
