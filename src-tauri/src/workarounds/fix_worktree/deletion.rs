use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, Halt};
use tauri::{AppHandle, Manager, Runtime};

use super::holdings::Holdings;
use super::names;
use super::repository::{atlas_branches, common_dir, recorded_admin, remove_check_worktrees};
use super::{FixStarts, end_fix_conversations, fixes_root, group_of};
use crate::git::{Changed, changed};
use crate::workarounds::operations::{
    FixDeleteFailure, FixWorktreeDelete, FixWorktreeDeleteInput, FixWorktreeDeleted,
    FixWorktreeLoss, LostPaths,
};

/// How many of each kind the question can name.
const NAMED: usize = 100;

/// What deleting a fix needs of the app.
#[derive(Clone)]
pub(crate) struct Fixes(Arc<dyn FixesOfTheApp>);

pub(super) trait FixesOfTheApp: Send + Sync {
    fn starts(&self) -> &FixStarts;
    fn root(&self) -> Result<PathBuf, String>;
    /// Returns once no agent can change the fix's files.
    fn end_conversations(&self, branch: &str) -> Result<(), String>;
}

impl<R: Runtime> FixesOfTheApp for AppHandle<R> {
    fn starts(&self) -> &FixStarts {
        self.state::<FixStarts>().inner()
    }

    fn root(&self) -> Result<PathBuf, String> {
        fixes_root(self)
    }

    fn end_conversations(&self, branch: &str) -> Result<(), String> {
        end_fix_conversations(self, branch)
    }
}

impl Fixes {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self(Arc::new(app.clone()))
    }
}

pub(crate) struct FixPlace {
    repo_root: PathBuf,
    /// The folder of this repository's fixes.
    group: PathBuf,
    branch: String,
}

impl FixPlace {
    fn read(&self) -> Result<Holdings, FixDeleteFailure> {
        Holdings::read(&self.repo_root, &self.group, &self.branch)
    }
}

fn named<T: Clone>(all: &[T]) -> (Vec<T>, u32) {
    let more = all.len().saturating_sub(NAMED);
    let first = all.iter().take(NAMED).cloned().collect();
    (first, u32::try_from(more).unwrap_or(u32::MAX))
}

fn lost(all: &[String]) -> LostPaths {
    let (paths, more) = named(all);
    LostPaths { paths, more }
}

impl Performs<FixWorktreeDelete> for Fixes {
    type Target = FixPlace;
    type Seen = Holdings;

    fn offer(&self, input: FixWorktreeDeleteInput, _: &Budget) -> OfferOf<FixWorktreeDelete, Self> {
        let branch = input.branch.as_str().to_string();
        let repo_root = Some(&branch)
            .filter(|branch| names::is_fix_branch(branch))
            .and_then(|branch| self.0.starts().repository_of(branch))
            .ok_or(Halt::Refused(FixDeleteFailure::NotAFix))?;
        let root = self
            .0
            .root()
            .map_err(|_| Halt::Refused(FixDeleteFailure::Unreadable))?;
        let place = FixPlace {
            group: group_of(&root, &repo_root),
            repo_root,
            branch,
        };
        let holdings = place.read().map_err(Halt::Refused)?;
        let (commits, more_commits) = named(&holdings.commits);
        let shown = FixWorktreeLoss {
            worktree: holdings.worktree.to_string_lossy().into_owned(),
            commits,
            more_commits,
            uncommitted: lost(&holdings.changes.kept),
            left_out: lost(&holdings.changes.left_out),
            ignored: lost(&holdings.changes.ignored),
        };
        Ok(Offered {
            shown,
            targets: vec![(place, holdings)],
        })
    }

    fn look(&self, place: &FixPlace) -> Result<Holdings, FixDeleteFailure> {
        place.read()
    }

    fn recorded(place: &FixPlace, seen: &Holdings) -> Record {
        let count = |many: usize| u64::try_from(many).unwrap_or(u64::MAX);
        let changes = &seen.changes;
        Record::default()
            .name("branch", &place.branch)
            .name("sha", &seen.tip)
            .number("commits", count(seen.commits.len()))
            .number(
                "files",
                count(changes.kept.len() + changes.left_out.len() + changes.ignored.len()),
            )
    }

    fn word(did: &FixWorktreeDeleted) -> &'static str {
        match did {
            FixWorktreeDeleted::Whole => "done",
            FixWorktreeDeleted::BranchKept => "folder-only",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, FixPlace, Holdings>,
    ) -> Became<FixWorktreeDeleted, FixDeleteFailure> {
        let (place, seen) = (cleared.target(), cleared.seen());
        if self.0.end_conversations(&place.branch).is_err() {
            return Became::NotDone(FixDeleteFailure::AgentStillRunning);
        }
        // Until here an agent could write on.
        match place.read() {
            Ok(now) if now == *seen => {}
            Ok(_) => return Became::NotDone(FixDeleteFailure::ChangedSince),
            Err(failure) => return Became::NotDone(failure),
        }
        let Ok(common) = common_dir(&place.repo_root) else {
            return Became::NotDone(FixDeleteFailure::Unreadable);
        };
        let record = recorded_admin(&common, &seen.worktree);
        if remove_check_worktrees(cleared.turn(), &place.repo_root, &seen.worktree).is_err()
            || delete_worktree(&seen.worktree).is_err()
        {
            return Became::NotDone(FixDeleteFailure::PartlyDeleted);
        }
        let is_forgotten = record.is_none_or(|record| fs::remove_dir_all(record).is_ok());
        let went = if is_forgotten {
            delete_branch(cleared.turn(), place, &seen.tip)
        } else {
            Became::NotDone(())
        };
        let did = match went {
            Became::Done(()) => FixWorktreeDeleted::Whole,
            Became::NotDone(()) => FixWorktreeDeleted::BranchKept,
            Became::Unknown => return Became::Unknown,
        };
        self.0.starts().forget(&place.branch);
        // Each goes once it is empty.
        if let Some(folder) = seen.worktree.parent() {
            let _ = fs::remove_dir(folder);
            let _ = fs::remove_dir(&place.group);
        }
        Became::Done(did)
    }

    fn claims(targets: &[(FixPlace, Holdings)]) -> Vec<Claim> {
        targets
            .iter()
            .map(|(place, _)| Claim::repository(&place.repo_root))
            .collect()
    }
}

/// Without Git, which would walk what a job of the agent may still change. The `.git` file goes
/// last: a folder half deleted is still the fix's worktree, so it can be asked for again.
fn delete_worktree(worktree: &Path) -> io::Result<()> {
    for entry in fs::read_dir(worktree)? {
        let entry = entry?;
        if entry.file_name() == ".git" {
            continue;
        }
        if entry.file_type()?.is_dir() {
            fs::remove_dir_all(entry.path())?;
        } else {
            fs::remove_file(entry.path())?;
        }
    }
    fs::remove_dir_all(worktree)
}

/// Only while it still points at the commit that was looked at.
fn delete_branch(_: &Turn, place: &FixPlace, tip: &str) -> Became<(), ()> {
    let reference = format!("refs/heads/{}", place.branch);
    let is_there = || atlas_branches(&place.repo_root).map(|all| all.contains_key(&place.branch));
    let deleted = ["update-ref", "-d", &reference, tip];
    match changed(&place.repo_root, &deleted, is_there) {
        Changed::Done | Changed::CannotTell(Ok(false)) => {}
        Changed::NotDone | Changed::CannotTell(Ok(true)) => return Became::NotDone(()),
        Changed::CannotTell(Err(_)) => return Became::Unknown,
    }
    let section = format!("branch.{}", place.branch);
    // The branch is gone either way.
    let _ = changed(
        &place.repo_root,
        &["config", "--local", "--remove-section", &section],
        || (),
    );
    Became::Done(())
}

#[cfg(test)]
mod tests;
