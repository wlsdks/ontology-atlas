use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferId, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, Halt};

use super::grant::still_granted;
use super::now::{BranchNow, WorktreeNow};
use super::plan::{PUT_BACK, WorktreeTarget, settings_of};
use super::removal::named;
use super::removed::Removed;
use crate::cleaning::Cleaning;
use crate::operations::{
    CleanupPutBack, CleanupPutBackFailure, CleanupRestored, WorkStatusCleanup,
    WorkStatusCleanupPutBack, WorkStatusCleanupPutBackInput,
};
use agents_at_work::repository_refused::RepositoryRefused;
use agents_at_work::running::{HeldAt, IntoFolder};
use git_calls::changed::{Changed, changed};

/// What stands where the branch and the folder were.
#[derive(PartialEq)]
pub(crate) struct Places {
    /// The grant's real path of the root.
    root: PathBuf,
    branch: Option<BranchNow>,
    folder: Option<WorktreeNow>,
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
                .map(|worktree| WorktreeNow::read(&root, worktree)),
            root,
        })
    }
}

impl Performs<WorkStatusCleanupPutBack> for Cleaning {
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
            Some(BranchNow::At(sha)) if *sha != removed.sha && !removed.is_branch_there => {
                Err(CleanupPutBackFailure::BranchTaken)
            }
            _ if places.folder == Some(WorktreeNow::Unread) => Err(
                CleanupPutBackFailure::Repository(RepositoryRefused::Unreadable),
            ),
            _ => Ok(places),
        }
    }

    fn recorded(removed: &Removed, _: &Places) -> Record {
        named(removed.branch.as_deref(), removed.worktree.as_ref())
            .in_repository(&removed.root)
            .name("sha", &removed.sha)
            .number("worktrees", u64::from(removed.worktree.is_some()))
    }

    fn word(did: &CleanupRestored) -> &'static str {
        match did {
            CleanupRestored::Whole => "done",
            CleanupRestored::FolderTaken | CleanupRestored::FolderStopped => "branch-only",
            CleanupRestored::SettingsStopped => "without-settings",
            CleanupRestored::FilesHeld => "without-files",
            CleanupRestored::StillStands => "stood",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Removed, Places>,
    ) -> Became<CleanupRestored, CleanupPutBackFailure> {
        let (removed, places) = (cleared.target(), cleared.seen());
        let is_branch_made = match (&removed.branch, &places.branch) {
            (Some(name), Some(BranchNow::Free)) => {
                match make_branch(cleared.turn(), name, removed, places) {
                    Became::Done(()) => {
                        // What is committed on it from here on is on this same branch.
                        let press = removed.press;
                        self.last_removal.branch_is_there(press, &removed.key);
                        true
                    }
                    Became::NotDone(()) => {
                        return Became::NotDone(CleanupPutBackFailure::GitStopped);
                    }
                    Became::Unknown => return Became::Unknown,
                }
            }
            _ => false,
        };
        let is_whole = removed.branch.as_deref().is_none_or(|name| {
            restore_settings(cleared.turn(), &places.root, name, &removed.settings)
        });
        // Without the folder it is back in part, or not at all where there was no branch to make.
        let without_folder = |part, failure| {
            if is_branch_made {
                Became::Done(part)
            } else {
                Became::NotDone(failure)
            }
        };
        if let Some(worktree) = &removed.worktree {
            match &places.folder {
                Some(WorktreeNow::Gone | WorktreeNow::RecordOnly) => {}
                Some(WorktreeNow::Stands(branch)) if *branch == removed.branch => {
                    let restored = match &removed.files {
                        None => CleanupRestored::StillStands,
                        Some(files) => {
                            if !self.are_back(
                                cleared.turn(),
                                &worktree.path,
                                files,
                                IntoFolder::Standing,
                            ) {
                                return Became::Done(CleanupRestored::FilesHeld);
                            }
                            CleanupRestored::Whole
                        }
                    };
                    self.last_removal.forget(removed.press, &removed.key);
                    return Became::Done(restored);
                }
                _ => {
                    return without_folder(
                        CleanupRestored::FolderTaken,
                        CleanupPutBackFailure::FolderTaken,
                    );
                }
            }
            match add_worktree(cleared.turn(), &places.root, removed, worktree) {
                Became::Done(()) => {}
                Became::NotDone(()) => {
                    return without_folder(
                        CleanupRestored::FolderStopped,
                        CleanupPutBackFailure::GitStopped,
                    );
                }
                Became::Unknown => return Became::Unknown,
            }
            if let Some(files) = &removed.files
                && !self.are_back(cleared.turn(), &worktree.path, files, IntoFolder::New)
            {
                return Became::Done(CleanupRestored::FilesHeld);
            }
        }
        if !is_whole {
            self.last_removal
                .branch_is_there(removed.press, &removed.key);
            return Became::Done(CleanupRestored::SettingsStopped);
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

impl Cleaning {
    /// Whether all of `files` are in `folder` again; until then they are held still.
    fn are_back(&self, turn: &Turn, folder: &Path, files: &HeldAt, into: IntoFolder) -> bool {
        let is_whole = (self.holds_files.give_back)(turn, folder, files, into);
        if is_whole {
            (self.holds_files.let_go)(turn, folder, files);
        }
        is_whole
    }
}

/// Only while no branch has the name.
fn make_branch(turn: &Turn, name: &str, removed: &Removed, places: &Places) -> Became<(), ()> {
    let root = &places.root;
    let reference = format!("refs/heads/{name}");
    let made = ["update-ref", "-m", PUT_BACK, &reference, &removed.sha, ""];
    match changed(turn, root, &made, || BranchNow::read(root, name)) {
        Changed::Done => {}
        Changed::CannotTell(BranchNow::At(sha)) if sha == removed.sha => {}
        Changed::NotDone => return Became::NotDone(()),
        Changed::CannotTell(_) => return Became::Unknown,
    }
    Became::Done(())
}

/// Whether every setting is there again. One the branch has by now stays as it is.
fn restore_settings(turn: &Turn, root: &Path, branch: &str, settings: &[(String, String)]) -> bool {
    if settings.is_empty() {
        return true;
    }
    let Some(now) = settings_of(root, branch) else {
        return false;
    };
    settings
        .iter()
        .filter(|(name, _)| !now.iter().any(|(there, _)| there == name))
        .all(|(name, value)| {
            let setting = format!("branch.{branch}.{name}");
            let added = ["config", "--local", "--add", &setting, value];
            matches!(changed(turn, root, &added, || ()), Changed::Done)
        })
}

fn add_worktree(
    turn: &Turn,
    root: &Path,
    removed: &Removed,
    worktree: &WorktreeTarget,
) -> Became<(), ()> {
    let path = worktree.arg();
    let added = match &removed.branch {
        Some(name) => ["worktree", "add", "-q", &path, name].to_vec(),
        None => ["worktree", "add", "-q", "--detach", &path, &removed.sha].to_vec(),
    };
    // A folder that is there after a cut run may lack files, which no quick look tells.
    match changed(turn, root, &added, || ()) {
        Changed::Done => Became::Done(()),
        Changed::NotDone => Became::NotDone(()),
        Changed::CannotTell(()) => Became::Unknown,
    }
}
