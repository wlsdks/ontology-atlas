//! The branch and the folder a task works in, and what has to be made of them first.

use std::path::{Path, PathBuf};
use std::time::Duration;

use confined_files::is_same_folder;
use serde::Serialize;
use uuid::Uuid;

use crate::answers::{Refusal, StartingPoint};
use crate::branch_name::collide;
use crate::git::Git;
use crate::place::is_worktree_of;
use crate::project::{Project, Reserved, is_something_at, point_at};
use crate::tasks::Settings;

const LOCAL_BRANCHES: &str = "refs/heads/";
const REMOTE_BRANCHES: &str = "refs/remotes/";
/// How long a count of what is uncommitted may keep the person waiting.
const LOOK_FOR_UNCOMMITTED: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Makes {
    BranchAndWorktree,
    /// A branch here that follows the one of the remote, and its worktree.
    FollowingBranchAndWorktree,
    /// The branch stands already, and no start takes it away.
    Worktree,
    /// The branch is checked out in a worktree nobody works in for Atlas, and the task goes on there.
    Nothing,
}

impl Makes {
    pub(crate) fn a_branch(self) -> bool {
        matches!(
            self,
            Self::BranchAndWorktree | Self::FollowingBranchAndWorktree
        )
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Destination {
    pub(crate) branch: String,
    pub(crate) folder: PathBuf,
    /// Where a new branch begins, or the newest commit of one that is there.
    pub(crate) from: StartingPoint,
    pub(crate) makes: Makes,
}

/// A task on the list, by what a new one may not take from it.
pub(crate) struct Occupied {
    pub(crate) task: Uuid,
    pub(crate) branch: String,
    pub(crate) folder: PathBuf,
}

impl Destination {
    pub(crate) fn new_branch(project: &Project, branch: String) -> Self {
        Self {
            folder: project.folder_of(&branch),
            branch,
            from: project.from.clone(),
            makes: Makes::BranchAndWorktree,
        }
    }

    /// The branch `reference` names in full. One of a remote that has its namesake here means that one, as
    /// `git checkout` takes it.
    pub(crate) fn existing_branch(
        project: &Project,
        reference: &str,
        reserved: &Reserved,
        occupied: &[Occupied],
        settings: &Settings,
    ) -> Result<Self, Refusal> {
        let of_a_remote = reference
            .strip_prefix(REMOTE_BRANCHES)
            .and_then(|name| name.split_once('/'))
            .map(|(_, branch)| branch);
        let branch = of_a_remote
            .or_else(|| reference.strip_prefix(LOCAL_BRANCHES))
            .ok_or(Refusal::BranchGone)?;
        let here = format!("{LOCAL_BRANCHES}{branch}");
        let is_here = project.has_reference(&here);
        let reference = if is_here { here.as_str() } else { reference };
        if !project.has_reference(reference) {
            return Err(Refusal::BranchGone);
        }
        if reserved.branches.iter().any(|one| collide(one, branch)) {
            return Err(Refusal::AlreadyStarting);
        }
        let git = Git::at(&project.top, (settings.environment)());
        let from = point_at(&git, &project.shared, reference).ok_or(Refusal::BranchGone)?;
        let branch = branch.to_string();
        if let Some(folder) = worktree_in_use(project, &branch, occupied)? {
            return Ok(Self {
                branch,
                folder,
                from,
                makes: Makes::Nothing,
            });
        }
        let folders_of_tasks = occupied.iter().map(|one| one.folder.as_path());
        Ok(Self {
            folder: project.free_folder(&branch, reserved, &folders_of_tasks.collect::<Vec<_>>()),
            branch,
            from,
            makes: if is_here {
                Makes::Worktree
            } else {
                Makes::FollowingBranchAndWorktree
            },
        })
    }
}

/// The linked worktree that has `branch` checked out, where a task may go on in it.
fn worktree_in_use(
    project: &Project,
    branch: &str,
    occupied: &[Occupied],
) -> Result<Option<PathBuf>, Refusal> {
    let Some(listed) = project.worktree_of(branch) else {
        return Ok(None);
    };
    let folder = listed.path.clone();
    if project.is_own_checkout(&folder) {
        return Err(Refusal::BranchOpenHere { folder });
    }
    // An agent may have changed the branch in its folder since.
    let is_there = |one: &&Occupied| is_same_folder(&one.folder, &folder);
    if let Some(taken) = occupied.iter().find(is_there) {
        return Err(Refusal::BranchHasTask { task: taken.task });
    }
    if listed.is_unfinished {
        Err(Refusal::FolderUnfinished)
    } else if !is_something_at(&folder) {
        Err(Refusal::FolderGone)
    } else if !is_worktree_of(&folder, &project.shared) {
        Err(Refusal::FolderReplaced)
    } else {
        Ok(Some(folder))
    }
}

/// How many files of the worktree are changed or new. `None` where Git does not say in time.
pub(crate) fn uncommitted_in(folder: &Path, settings: &Settings) -> Option<usize> {
    let git = Git::at(folder, (settings.environment)());
    let status = ["status", "--porcelain", "-z", "--no-renames"];
    let answer = git.run_within(&status, Some(LOOK_FOR_UNCOMMITTED))?;
    let is_a_file = |row: &&[u8]| !row.is_empty();
    answer.success().then(|| {
        answer
            .stdout
            .split(|byte| *byte == 0)
            .filter(is_a_file)
            .count()
    })
}
