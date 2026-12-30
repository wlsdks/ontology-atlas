use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, ByteSize, Halt, Moment};

use super::grant::{repository, still_granted};
use super::holders;
use super::kept_files::let_go_of_old;
use super::now::{BranchNow, WorktreeNow, free_bytes};
use super::plan::{
    Census, Ignored, Item, Plan, Verdict, WorktreeTarget, fetch_and_plan, is_as_judged,
    is_branch_in_use, plan_without_fetch, recheck, settings_of,
};
use super::removed::Removed;
use super::stops::StopMark;
use crate::cleaning::Cleaning;
use crate::operations::{
    CleanupFailure, CleanupItem, CleanupKept, CleanupLeft, CleanupPlan, CleanupRemoved,
    CleanupStopId, FetchState, WorkStatusCleanup, WorkStatusCleanupInput,
};
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::repository_refused::RepositoryRefused;
use agents_at_work::running::FilesHeld;
use git_calls::changed::{Changed, changed};
use git_calls::running::Part;
use git_calls::turn::claims_of;

pub(crate) struct Merged {
    root: PathBuf,
    key: String,
    branch: Option<String>,
    /// Which base it is judged against.
    fetch: FetchState,
    stop: StopMark,
}

/// What it was judged by, and all that Put back needs.
#[derive(PartialEq)]
pub(crate) struct MergedSeen {
    /// The grant's real path of the root.
    root: PathBuf,
    base_sha: String,
    sha: String,
    worktree: Option<WorktreeTarget>,
    settings: Vec<(String, String)>,
    ignored: Ignored,
}

fn item_shown(root: &Path, item: &Item) -> CleanupItem {
    CleanupItem {
        key: item.key.clone(),
        branch: item.branch.clone(),
        sha: item.sha.clone(),
        worktree: item.worktree.as_ref().map(WorktreeTarget::folder_name),
        place: item.worktree.as_ref().and_then(|worktree| {
            let inside = worktree.path.strip_prefix(root).ok()?;
            Some(inside.to_string_lossy().into_owned())
        }),
        last_commit_at: item
            .last_commit_at
            .and_then(|seconds| Moment::at_epoch_ms(seconds.checked_mul(1_000)?)),
        is_without_work: item.is_without_work,
    }
}

fn plan_shown(plan: &Plan, stop_id: Option<CleanupStopId>) -> CleanupPlan {
    let shown = |item| item_shown(&plan.root, item);
    let fetched_at = plan.fetch.at.and_then(|at| i64::try_from(at).ok());
    CleanupPlan {
        stop_id,
        base_branch: plan.base_branch.clone(),
        fetch: plan.fetch.state,
        fetched_at: fetched_at.and_then(Moment::at_epoch_ms),
        remove: plan.remove.iter().map(shown).collect(),
        kept: plan
            .kept
            .iter()
            .map(|(item, reason)| CleanupKept {
                item: shown(item),
                reason: reason.clone(),
            })
            .collect(),
    }
}

fn not_judged(why: &str) -> CleanupFailure {
    match why {
        "no-base" => CleanupFailure::NoBase,
        _ => CleanupFailure::Repository(RepositoryRefused::Unreadable),
    }
}

/// What a press would be offered, but for what origin would say now.
pub(crate) fn plan_as_last_fetched(
    asked: &AskedRepository,
    tasks: Option<Vec<PathBuf>>,
) -> Result<CleanupPlan, CleanupFailure> {
    let root = repository(asked).map_err(CleanupFailure::Repository)?;
    let plan = plan_without_fetch(&root, holders(), tasks).map_err(not_judged)?;
    Ok(plan_shown(&plan, None))
}

impl Performs<WorkStatusCleanup> for Cleaning {
    type Target = Merged;
    type Seen = MergedSeen;

    fn offer(&self, input: WorkStatusCleanupInput, _: &Budget) -> OfferOf<WorkStatusCleanup, Self> {
        let refused = |why| Halt::Refused(CleanupFailure::Repository(why));
        let root = repository(&input.repository_path).map_err(refused)?;
        let plan = fetch_and_plan(&self.turns, &root, holders(), (self.task_folders)())
            .map_err(|why| Halt::Refused(not_judged(why)))?;
        let (stop_id, stop) = self.stops.offered();
        let shown = plan_shown(&plan, Some(CleanupStopId(stop_id)));
        let fetch = match plan.fetch.state {
            FetchState::NoRemote => FetchState::NoRemote,
            FetchState::Fetched | FetchState::Failed | FetchState::NotFetched => {
                FetchState::Fetched
            }
        };
        let target = |item: Item| {
            let seen = MergedSeen {
                root: plan.root.clone(),
                base_sha: plan.base_sha.clone(),
                sha: item.sha,
                worktree: item.worktree,
                settings: item.settings,
                ignored: item.ignored,
            };
            let target = Merged {
                root: plan.root.clone(),
                key: item.key,
                branch: item.branch,
                fetch,
                stop: stop.clone(),
            };
            (target, seen)
        };
        Ok(Offered {
            shown,
            targets: plan.remove.into_iter().map(target).collect(),
        })
    }

    fn look(&self, target: &Merged) -> Result<MergedSeen, CleanupFailure> {
        // At the start of its turn alone: from here on it is finished whole.
        if target.stop.is_set() {
            return Err(CleanupFailure::Stopped);
        }
        let root = still_granted(&target.root).map_err(CleanupFailure::Repository)?;
        // Read last, as `recheck` says.
        let nobody = Some(Vec::new());
        let census = Census::read(&root, nobody, (self.task_folders)(), target.fetch)
            .map_err(|_| CleanupFailure::Changed)?;
        match recheck(&census, &target.key, holders) {
            None => Err(CleanupFailure::Gone),
            Some((item, Verdict::Remove(ignored))) => Ok(MergedSeen {
                base_sha: census.base_sha().to_string(),
                sha: item.sha,
                worktree: item.worktree,
                settings: match &item.branch {
                    None => Vec::new(),
                    Some(name) => settings_of(&root, name).ok_or(CleanupFailure::Changed)?,
                },
                ignored,
                root,
            }),
            Some((_, Verdict::Keep(_) | Verdict::Unlisted)) => Err(CleanupFailure::Changed),
        }
    }

    fn recorded(target: &Merged, seen: &MergedSeen) -> Record {
        named(target.branch.as_deref(), seen.worktree.as_ref())
            .in_repository(&seen.root)
            .name("sha", &seen.sha)
            .number("worktrees", u64::from(seen.worktree.is_some()))
    }

    fn word(did: &CleanupRemoved) -> &'static str {
        match did.left {
            CleanupLeft::Nothing => "done",
            CleanupLeft::Branch => "folder-only",
            CleanupLeft::Folder => "part-of-folder",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Merged, MergedSeen>,
    ) -> Became<CleanupRemoved, CleanupFailure> {
        let (target, seen, press) = (cleared.target(), cleared.seen(), cleared.press());
        let turn = cleared.turn();
        let held = match &seen.worktree {
            Some(worktree) if !seen.ignored.only_here.is_empty() => {
                match (self.holds_files.hold)(turn, &worktree.path, &seen.ignored.only_here) {
                    Some(held) => Some(held),
                    None => return Became::NotDone(CleanupFailure::FilesNotHeld),
                }
            }
            _ => None,
        };
        self.last_removal.keep(Removed {
            press,
            root: seen.root.clone(),
            key: target.key.clone(),
            branch: target.branch.clone(),
            sha: seen.sha.clone(),
            worktree: seen.worktree.clone(),
            settings: seen.settings.clone(),
            is_branch_there: false,
            files: held.as_ref().map(|held| held.at.clone()),
        });
        let free = || free_bytes(&seen.root).map(ByteSize::of);
        let free_before_bytes = free();
        let became = remove(turn, target.branch.as_deref(), seen, held.as_ref());
        match &became {
            Became::NotDone(_) => {
                self.last_removal.forget(press, &target.key);
                if let Some(held) = &held {
                    (self.holds_files.let_go)(turn, &seen.root, &held.at);
                }
            }
            Became::Done(left) => {
                if *left != CleanupLeft::Nothing {
                    self.last_removal.branch_is_there(press, &target.key);
                }
                self.last_removal.let_go_before(press);
                let_go_of_old(&self.holds_files, turn, &seen.root, seconds_now());
            }
            // Perhaps nothing was removed, so what an earlier press removed can still be put back.
            Became::Unknown => {}
        }
        match became {
            Became::Done(left) => Became::Done(CleanupRemoved {
                left,
                free_before_bytes,
                free_after_bytes: free(),
            }),
            Became::NotDone(why) => Became::NotDone(why),
            Became::Unknown => Became::Unknown,
        }
    }

    fn claims(targets: &[(Merged, MergedSeen)]) -> Vec<Claim> {
        // Its remote too: what is on it made these safe to remove.
        let repository = targets.first();
        let repository = repository.map(|(_, seen)| claims_of(&seen.root, Part::Both));
        // A start of work still writes in the one it is making.
        let folders = targets
            .iter()
            .filter_map(|(_, seen)| seen.worktree.as_ref());
        std::iter::once(Claim::act::<WorkStatusCleanup>())
            .chain(repository.into_iter().flatten())
            .chain(folders.map(|worktree| Claim::file(&worktree.path)))
            .collect()
    }
}

/// A detached worktree has no branch to be told by.
pub(super) fn named(branch: Option<&str>, worktree: Option<&WorktreeTarget>) -> Record {
    match (branch, worktree) {
        (Some(name), _) => Record::default().name("branch", name),
        (None, Some(worktree)) => Record::default().place("folder", &worktree.path),
        (None, None) => Record::default(),
    }
}

fn seconds_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

/// The worktree, and once it is gone its branch. `held` is what Git holds of its files.
pub(super) fn remove(
    turn: &Turn,
    branch: Option<&str>,
    seen: &MergedSeen,
    held: Option<&FilesHeld>,
) -> Became<CleanupLeft, CleanupFailure> {
    if let Some(worktree) = &seen.worktree {
        match remove_worktree(turn, seen, worktree, held) {
            Became::Done(CleanupLeft::Nothing) => {}
            otherwise => return otherwise,
        }
    }
    let Some(name) = branch else {
        return Became::Done(CleanupLeft::Nothing);
    };
    match (delete_branch(turn, name, seen), &seen.worktree) {
        (BranchEnd::Deleted, _) | (BranchEnd::WasGone, Some(_)) => {
            Became::Done(CleanupLeft::Nothing)
        }
        (BranchEnd::WasGone, None) => Became::NotDone(CleanupFailure::Gone),
        (BranchEnd::InUse, None) => Became::NotDone(CleanupFailure::Changed),
        (BranchEnd::Refused, None) => Became::NotDone(CleanupFailure::GitStopped),
        (BranchEnd::InUse | BranchEnd::Refused, Some(_)) => Became::Done(CleanupLeft::Branch),
        (BranchEnd::CannotTell, _) => Became::Unknown,
    }
}

fn remove_worktree(
    turn: &Turn,
    seen: &MergedSeen,
    worktree: &WorktreeTarget,
    held: Option<&FilesHeld>,
) -> Became<CleanupLeft, CleanupFailure> {
    if !is_as_judged(worktree, &seen.sha, &seen.ignored)
        || held.is_some_and(|held| !(held.is_all_of)(&worktree.path))
    {
        return Became::NotDone(CleanupFailure::Changed);
    }
    let path = worktree.arg();
    let unlock = ["worktree", "unlock", &path];
    if worktree.stale_lock && !matches!(changed(turn, &seen.root, &unlock, || ()), Changed::Done) {
        return Became::NotDone(CleanupFailure::GitStopped);
    }
    let now = || WorktreeNow::read(&seen.root, worktree);
    match changed(turn, &seen.root, &["worktree", "remove", &path], now) {
        Changed::Done | Changed::CannotTell(WorktreeNow::Gone) => {
            Became::Done(CleanupLeft::Nothing)
        }
        // Git says no before it deletes anything, and also once it could not delete everything.
        Changed::NotDone => match now() {
            WorktreeNow::Gone | WorktreeNow::RecordOnly => Became::Done(CleanupLeft::Nothing),
            WorktreeNow::FolderOnly => Became::Done(CleanupLeft::Folder),
            WorktreeNow::Stands(_) => Became::NotDone(CleanupFailure::GitStopped),
            WorktreeNow::InPart | WorktreeNow::Unread => Became::Unknown,
        },
        Changed::CannotTell(_) => Became::Unknown,
    }
}

enum BranchEnd {
    Deleted,
    /// Something else deleted it meanwhile.
    WasGone,
    /// Another worktree is on it by now.
    InUse,
    Refused,
    CannotTell,
}

/// Only while it still points at the sha that was judged, and no worktree is on it.
fn delete_branch(turn: &Turn, name: &str, seen: &MergedSeen) -> BranchEnd {
    if is_branch_in_use(&seen.root, name) {
        return BranchEnd::InUse;
    }
    let now = || BranchNow::read(&seen.root, name);
    let reference = format!("refs/heads/{name}");
    let deleted = ["update-ref", "-d", &reference, &seen.sha];
    match changed(turn, &seen.root, &deleted, now) {
        Changed::Done | Changed::CannotTell(BranchNow::Free) => {}
        Changed::NotDone => {
            return match now() {
                BranchNow::Free => BranchEnd::WasGone,
                BranchNow::At(_) => BranchEnd::Refused,
                BranchNow::Unread => BranchEnd::CannotTell,
            };
        }
        Changed::CannotTell(BranchNow::At(_) | BranchNow::Unread) => return BranchEnd::CannotTell,
    }
    if !seen.settings.is_empty() {
        let section = format!("branch.{name}");
        // The branch is gone either way.
        let _ = changed(
            turn,
            &seen.root,
            &["config", "--remove-section", &section],
            || (),
        );
    }
    BranchEnd::Deleted
}

#[cfg(test)]
impl Merged {
    pub(super) fn of(root: &Path, branch: &str) -> Self {
        Self {
            root: root.to_path_buf(),
            key: format!("branch:{branch}"),
            branch: Some(branch.to_string()),
            fetch: FetchState::Fetched,
            stop: StopMark::default(),
        }
    }
}
