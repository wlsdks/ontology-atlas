use std::fs;
use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use act_door::{Became, Claim, Cleared, OfferId, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, Halt};
use tauri::{AppHandle, Manager, Runtime};

use super::files::{Files, Left};
use super::holdings::{Folder, Holdings};
use super::repository::{
    atlas_branches, fix_folder, forget_gone, is_being_deleted, put_back, set_aside,
};
use super::{FixStarts, end_fix_conversations, fixes_root, group_of};
use crate::count::CountCache;
use crate::fix_check::commits_of_no_branch;
use crate::operations::{
    FixDeleteFailure, FixWorktreeDelete, FixWorktreeDeleteInput, FixWorktreeDeleted,
    FixWorktreeLoss, LostPaths,
};
use git_calls::changed::{Changed, changed};
use git_calls::running::Part;
use git_calls::turn::claims_of;

/// How many of each kind the question can name.
const NAMED: usize = 100;

/// What the operations on a fix need of the app.
#[derive(Clone)]
pub struct Fixes(Arc<dyn FixesOfTheApp>);

pub(crate) trait FixesOfTheApp: Send + Sync {
    fn starts(&self) -> &FixStarts;
    fn counted(&self) -> &CountCache;
    fn root(&self) -> Result<PathBuf, String>;
    /// Returns once no agent can change the fix's files.
    fn end_conversations(&self, branch: &str) -> Result<(), String>;
}

impl<R: Runtime> FixesOfTheApp for AppHandle<R> {
    fn starts(&self) -> &FixStarts {
        self.state::<FixStarts>().inner()
    }

    fn counted(&self) -> &CountCache {
        self.state::<CountCache>().inner()
    }

    fn root(&self) -> Result<PathBuf, String> {
        fixes_root(self)
    }

    fn end_conversations(&self, branch: &str) -> Result<(), String> {
        end_fix_conversations(self, branch)
    }
}

impl Fixes {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self(Arc::new(app.clone()))
    }

    pub(crate) fn app(&self) -> &dyn FixesOfTheApp {
        self.0.as_ref()
    }

    /// Fixes below `root` that no agent works in.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn of_a_test(starts: Arc<FixStarts>, root: PathBuf) -> Self {
        Self(Arc::new(TestFixes {
            starts,
            counted: CountCache::default(),
            root,
        }))
    }
}

#[cfg(any(test, feature = "test-hooks"))]
struct TestFixes {
    starts: Arc<FixStarts>,
    counted: CountCache,
    root: PathBuf,
}

#[cfg(any(test, feature = "test-hooks"))]
impl FixesOfTheApp for TestFixes {
    fn starts(&self) -> &FixStarts {
        &self.starts
    }

    fn counted(&self) -> &CountCache {
        &self.counted
    }

    fn root(&self) -> Result<PathBuf, String> {
        Ok(self.root.clone())
    }

    fn end_conversations(&self, _: &str) -> Result<(), String> {
        Ok(())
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
        let repo_root = self.0.starts().repository_of(&branch);
        let repo_root = repo_root.ok_or(Halt::Refused(FixDeleteFailure::NotAFix))?;
        let root = self
            .0
            .root()
            .map_err(|_| Halt::Refused(FixDeleteFailure::Unreadable))?;
        let place = FixPlace {
            group: group_of(&root, &repo_root),
            repo_root,
            branch,
        };
        let holdings = self.look(&place).map_err(Halt::Refused)?;
        let (commits, more_commits) = named(&holdings.commits);
        let shown = FixWorktreeLoss {
            stands: holdings.stands,
            worktree: holdings.worktree.to_string_lossy().into_owned(),
            commits,
            more_commits,
            unnamed_commits: holdings.unnamed_commits,
            uncommitted: lost(&holdings.changes.kept),
            left_out: lost(&holdings.changes.left_out),
            ignored: lost(&holdings.changes.ignored),
            checked: lost(&holdings.checked),
            deleted: u32::try_from(holdings.changes.deleted).unwrap_or(u32::MAX),
        };
        Ok(Offered {
            shown,
            targets: vec![(place, holdings)],
        })
    }

    fn look(&self, place: &FixPlace) -> Result<Holdings, FixDeleteFailure> {
        // Its start is still writing the files.
        if self.0.starts().is_filling(&place.branch) {
            return Err(FixDeleteFailure::StillChanging);
        }
        place.read()
    }

    fn recorded(place: &FixPlace, seen: &Holdings) -> Record {
        let count = |many: usize| u64::try_from(many).unwrap_or(u64::MAX);
        let changes = &seen.changes;
        Record::default()
            .in_repository(&place.repo_root)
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
        let mut aside = Vec::new();
        for folder in &seen.folders {
            match Aside::of(cleared.turn(), cleared.press(), folder) {
                Ok(folder) => aside.push(folder),
                Err(error) => {
                    let (request, why) = (cleared.press(), error.kind());
                    log::warn!("a fix's folder kept its name (request {request}): {why}");
                    aside.iter().for_each(Aside::put_back);
                    return Became::NotDone(FixDeleteFailure::InUse);
                }
            }
        }
        // From here on nobody finds the folders by the names they had.
        let (went, cleared) = cleared.out_of_turn(|| delete(&aside));
        if let Err(kept) = went {
            return Became::NotDone(kept);
        }
        let Ok(cleared) = cleared else {
            return Became::Done(FixWorktreeDeleted::BranchKept);
        };
        let folder = fix_folder(&place.group, &place.branch);
        // Others had their turn meanwhile, and since a prune only these records may name a commit.
        let records = seen.folders.iter().filter_map(|it| it.record.as_deref());
        let unnamed = commits_of_no_branch(&place.repo_root, &records.collect::<Vec<_>>());
        let are_forgotten = unnamed.is_ok_and(|now| now <= seen.unnamed_commits)
            && aside.iter().all(Aside::forget)
            && forget_gone(cleared.turn(), &place.repo_root, &folder).is_ok();
        for link in &seen.links {
            if fs::symlink_metadata(link).is_ok_and(|facts| facts.is_symlink()) {
                let _ = fs::remove_file(link);
            }
        }
        // Each goes once it is empty. A record that stays is found by the folder its worktree was in.
        if are_forgotten {
            let _ = fs::remove_dir(&folder);
            let _ = fs::remove_dir(&place.group);
        }
        // Somebody may use the branch by now, or only it may hold its commits.
        let is_as_seen = || place.read().is_ok_and(|now| now.has_the_branch_of(seen));
        let went = if are_forgotten && is_as_seen() {
            delete_branch(cleared.turn(), place, &seen.tip)
        } else {
            Became::NotDone(())
        };
        match went {
            Became::Done(()) => {
                self.0.starts().forget(&place.branch);
                Became::Done(FixWorktreeDeleted::Whole)
            }
            Became::NotDone(()) => Became::Done(FixWorktreeDeleted::BranchKept),
            Became::Unknown => Became::Unknown,
        }
    }

    fn claims(targets: &[(FixPlace, Holdings)]) -> Vec<Claim> {
        targets
            .iter()
            .flat_map(|(place, _)| claims_of(&place.repo_root, Part::Both))
            .collect()
    }
}

/// A folder under the name of one that is being deleted.
struct Aside<'seen> {
    path: PathBuf,
    record: Option<PathBuf>,
    files: &'seen Files,
    /// It had the name before, from a deletion that stopped on the way.
    had_the_name: bool,
    press: OfferId,
}

impl<'seen> Aside<'seen> {
    fn of(turn: &Turn, press: OfferId, folder: &'seen Folder) -> io::Result<Self> {
        let had_the_name = is_being_deleted(&folder.path);
        let path = if had_the_name {
            folder.path.clone()
        } else {
            set_aside(turn, &folder.path, folder.record.as_deref())?
        };
        Ok(Self {
            path,
            record: folder.record.clone(),
            files: &folder.files,
            had_the_name,
            press,
        })
    }

    /// Its record, which `git worktree list` may name by the name it had.
    fn forget(&self) -> bool {
        let record = self.record.as_ref();
        record.is_none_or(|record| match fs::remove_dir_all(record) {
            Ok(()) => true,
            Err(error) => error.kind() == io::ErrorKind::NotFound,
        })
    }

    fn put_back(&self) {
        if !self.had_the_name && put_back(&self.path, self.record.as_deref()).is_err() {
            let request = self.press;
            log::warn!("a fix's folder kept the name of one being deleted (request {request})");
        }
    }
}

/// All of it or nothing, where something was saved before the folders had their new names. What is
/// saved after that stays.
fn delete(folders: &[Aside<'_>]) -> Result<(), FixDeleteFailure> {
    let is_as_seen = |folder: &Aside| Files::of(&folder.path).is_ok_and(|now| now == *folder.files);
    if !folders.iter().all(is_as_seen) {
        folders.iter().for_each(Aside::put_back);
        return Err(FixDeleteFailure::ChangedSince);
    }
    let left = folders
        .iter()
        .map(|folder| folder.files.delete(&folder.path));
    let left = left.fold(Left::default(), |all, one| Left {
        new: all.new || one.new,
        refused: all.refused || one.refused,
    });
    match left {
        Left { refused: true, .. } => Err(FixDeleteFailure::PartlyDeleted),
        Left { new: true, .. } => Err(FixDeleteFailure::NewFilesKept),
        _ => Ok(()),
    }
}

/// Only while it still points at the commit that was looked at.
fn delete_branch(turn: &Turn, place: &FixPlace, tip: &str) -> Became<(), ()> {
    let reference = format!("refs/heads/{}", place.branch);
    let is_there = || atlas_branches(&place.repo_root).map(|all| all.contains_key(&place.branch));
    let deleted = ["update-ref", "-d", &reference, tip];
    match changed(turn, &place.repo_root, &deleted, is_there) {
        Changed::Done | Changed::CannotTell(Ok(false)) => {}
        Changed::NotDone | Changed::CannotTell(Ok(true)) => return Became::NotDone(()),
        Changed::CannotTell(Err(_)) => return Became::Unknown,
    }
    let section = format!("branch.{}", place.branch);
    // The branch is gone either way.
    let _ = changed(
        turn,
        &place.repo_root,
        &["config", "--local", "--remove-section", &section],
        || (),
    );
    Became::Done(())
}

#[cfg(test)]
pub(crate) mod tests;
