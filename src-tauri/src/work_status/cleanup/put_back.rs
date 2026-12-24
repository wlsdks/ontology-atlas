use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferId, OfferOf, Offered, Performs, Record};
use atlas_contract::{Budget, Halt};

use super::grant::{RepositoryRefused, still_granted};
use super::now::{BranchNow, FolderNow};
use super::plan::WorktreeTarget;
use super::removed::Removed;
use crate::git::{Changed, changed};
use crate::work_status::operations::{
    CleanupPutBack, CleanupPutBackFailure, CleanupRestored, WorkStatusCleanup,
    WorkStatusCleanupPutBack, WorkStatusCleanupPutBackInput,
};
use crate::work_status::running::Running;

/// What stands where the branch and the folder were.
#[derive(PartialEq)]
pub(crate) struct Places {
    /// The grant's real path of the root.
    root: PathBuf,
    branch: Option<BranchNow>,
    folder: Option<FolderNow>,
}

impl Places {
    fn read(removed: &Removed) -> Result<Self, CleanupPutBackFailure> {
        let root = still_granted(&removed.root).map_err(CleanupPutBackFailure::Repository)?;
        let branch = removed.branch.as_deref();
        Ok(Self {
            branch: branch.map(|name| BranchNow::read(&root, name)),
            folder: removed
                .worktree
                .as_ref()
                .map(|worktree| FolderNow::read(&worktree.path)),
            root,
        })
    }
}

impl Performs<WorkStatusCleanupPutBack> for Running {
    type Target = Removed;
    type Seen = Places;

    fn offer(
        &self,
        input: WorkStatusCleanupPutBackInput,
        _: &Budget,
    ) -> OfferOf<WorkStatusCleanupPutBack, Self> {
        let removed = OfferId::parse(input.removal.as_str())
            .map_or_default(|press| self.last_removal.of(press));
        if removed.is_empty() {
            return Err(Halt::Refused(CleanupPutBackFailure::NothingHeld));
        }
        let keys = removed.iter().map(|one| one.key.clone()).collect();
        let targets = removed
            .into_iter()
            .map(|one| Places::read(&one).map(|places| (one, places)))
            .collect::<Result<_, _>>()
            .map_err(Halt::Refused)?;
        Ok(Offered {
            shown: CleanupPutBack { keys },
            targets,
        })
    }

    fn look(&self, removed: &Removed) -> Result<Places, CleanupPutBackFailure> {
        let places = Places::read(removed)?;
        match &places.branch {
            Some(BranchNow::Unread) => Err(CleanupPutBackFailure::Repository(
                RepositoryRefused::Unreadable,
            )),
            Some(BranchNow::At(sha)) if *sha != removed.sha && !removed.is_branch_kept => {
                Err(CleanupPutBackFailure::BranchTaken)
            }
            _ => Ok(places),
        }
    }

    fn recorded(removed: &Removed, _: &Places) -> Record {
        Record::default()
            .name("branch", removed.branch.as_deref().unwrap_or_default())
            .name("sha", &removed.sha)
            .number("worktrees", u64::from(removed.worktree.is_some()))
    }

    fn word(did: &CleanupRestored) -> &'static str {
        match did {
            CleanupRestored::Whole => "done",
            CleanupRestored::FolderTaken | CleanupRestored::FolderStopped => "branch-only",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Removed, Places>,
    ) -> Became<CleanupRestored, CleanupPutBackFailure> {
        let (removed, places) = (cleared.target(), cleared.seen());
        let is_branch_made = match (&removed.branch, &places.branch) {
            (Some(name), Some(BranchNow::Free)) => match make_branch(name, removed, places) {
                Became::Done(()) => true,
                Became::NotDone(()) => {
                    return Became::NotDone(CleanupPutBackFailure::GitStopped);
                }
                Became::Unknown => return Became::Unknown,
            },
            _ => false,
        };
        // Without the folder it is back in part, or not at all where there was no branch to make.
        let without_folder = |part, failure| {
            if is_branch_made {
                Became::Done(part)
            } else {
                Became::NotDone(failure)
            }
        };
        if let Some(worktree) = &removed.worktree {
            if places.folder != Some(FolderNow::Free) {
                return without_folder(
                    CleanupRestored::FolderTaken,
                    CleanupPutBackFailure::FolderTaken,
                );
            }
            match add_worktree(&places.root, removed, worktree) {
                Became::Done(()) => {}
                Became::NotDone(()) => {
                    return without_folder(
                        CleanupRestored::FolderStopped,
                        CleanupPutBackFailure::GitStopped,
                    );
                }
                Became::Unknown => return Became::Unknown,
            }
        }
        self.last_removal.forget(removed.press, &removed.key);
        Became::Done(CleanupRestored::Whole)
    }

    /// Never beside a removal, whose claims these are.
    fn claims(targets: &[(Removed, Places)]) -> Vec<Claim> {
        let repository = targets
            .first()
            .map(|(_, seen)| Claim::repository(&seen.root));
        std::iter::once(Claim::act::<WorkStatusCleanup>())
            .chain(repository)
            .collect()
    }
}

/// Only while no branch has the name.
fn make_branch(name: &str, removed: &Removed, places: &Places) -> Became<(), ()> {
    let root = &places.root;
    let reference = format!("refs/heads/{name}");
    let made = ["update-ref", &reference, &removed.sha, ""];
    match changed(root, &made, || BranchNow::read(root, name)) {
        Changed::Done => {}
        Changed::CannotTell(BranchNow::At(sha)) if sha == removed.sha => {}
        Changed::NotDone => return Became::NotDone(()),
        Changed::CannotTell(_) => return Became::Unknown,
    }
    if let Some((remote, merge)) = &removed.upstream {
        for (setting, value) in [("remote", remote), ("merge", merge)] {
            let setting = format!("branch.{name}.{setting}");
            // A branch that follows nothing is whole.
            let _ = changed(root, &["config", &setting, value], || ());
        }
    }
    Became::Done(())
}

fn add_worktree(root: &Path, removed: &Removed, worktree: &WorktreeTarget) -> Became<(), ()> {
    let path = worktree.arg();
    let added = match &removed.branch {
        Some(name) => ["worktree", "add", "-q", &path, name].to_vec(),
        None => ["worktree", "add", "-q", "--detach", &path, &removed.sha].to_vec(),
    };
    // A folder that is there after a cut run may lack files, which no quick look tells.
    match changed(root, &added, || ()) {
        Changed::Done => Became::Done(()),
        Changed::NotDone => Became::NotDone(()),
        Changed::CannotTell(()) => Became::Unknown,
    }
}
