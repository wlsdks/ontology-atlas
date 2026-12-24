use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Budget, ByteSize, Halt, Moment};

use super::grant::{RepositoryRefused, repository, still_granted};
use super::holders;
use super::now::{BranchNow, WorktreeNow, free_bytes};
use super::plan::{
    Census, Item, Plan, Verdict, WorktreeTarget, fetch_and_plan, recheck, upstream_of,
};
use super::removed::Removed;
use crate::git::{Changed, changed};
use crate::work_status::operations::{
    CleanupFailure, CleanupItem, CleanupKept, CleanupLeft, CleanupPlan, CleanupRemoved, FetchState,
    WorkStatusCleanup, WorkStatusCleanupInput,
};
use crate::work_status::running::Running;

pub(crate) struct Merged {
    root: PathBuf,
    key: String,
    branch: Option<String>,
    /// Which base it is judged against.
    fetch: FetchState,
}

/// What it was judged by, and all that Put back needs.
#[derive(PartialEq)]
pub(crate) struct MergedSeen {
    /// The grant's real path of the root.
    root: PathBuf,
    base_sha: String,
    sha: String,
    worktree: Option<WorktreeTarget>,
    upstream: Option<(String, String)>,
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
    }
}

fn plan_shown(plan: &Plan) -> CleanupPlan {
    let shown = |item| item_shown(&plan.root, item);
    let fetched_at = plan.fetch.at.and_then(|at| i64::try_from(at).ok());
    CleanupPlan {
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

impl Performs<WorkStatusCleanup> for Running {
    type Target = Merged;
    type Seen = MergedSeen;

    fn offer(&self, input: WorkStatusCleanupInput, _: &Budget) -> OfferOf<WorkStatusCleanup, Self> {
        let refused = |why| Halt::Refused(CleanupFailure::Repository(why));
        let root = repository(&input.repository_path).map_err(refused)?;
        let plan = fetch_and_plan(&root, holders(&self.agent_pids())).map_err(|why| {
            Halt::Refused(match why {
                "no-base" => CleanupFailure::NoBase,
                _ => CleanupFailure::Repository(RepositoryRefused::Unreadable),
            })
        })?;
        let shown = plan_shown(&plan);
        let fetch = match plan.fetch.state {
            FetchState::NoRemote => FetchState::NoRemote,
            FetchState::Fetched | FetchState::Failed => FetchState::Fetched,
        };
        let target = |item: Item| {
            let seen = MergedSeen {
                root: plan.root.clone(),
                base_sha: plan.base_sha.clone(),
                sha: item.sha,
                worktree: item.worktree,
                upstream: item.upstream,
            };
            let target = Merged {
                root: plan.root.clone(),
                key: item.key,
                branch: item.branch,
                fetch,
            };
            (target, seen)
        };
        Ok(Offered {
            shown,
            targets: plan.remove.into_iter().map(target).collect(),
        })
    }

    fn look(&self, target: &Merged) -> Result<MergedSeen, CleanupFailure> {
        let root = still_granted(&target.root).map_err(CleanupFailure::Repository)?;
        let census = Census::read(&root, holders(&self.agent_pids()), target.fetch)
            .map_err(|_| CleanupFailure::Changed)?;
        match recheck(&census, &target.key) {
            None => Err(CleanupFailure::Gone),
            Some((item, Verdict::Remove)) => Ok(MergedSeen {
                base_sha: census.base_sha().to_string(),
                sha: item.sha,
                worktree: item.worktree,
                upstream: item.branch.and_then(|branch| upstream_of(&root, &branch)),
                root,
            }),
            Some((_, Verdict::Keep(_) | Verdict::Unlisted)) => Err(CleanupFailure::Changed),
        }
    }

    fn recorded(target: &Merged, seen: &MergedSeen) -> Record {
        Record::default()
            .name("branch", target.branch.as_deref().unwrap_or_default())
            .name("sha", &seen.sha)
            .number("worktrees", u64::from(seen.worktree.is_some()))
    }

    fn word(did: &CleanupRemoved) -> &'static str {
        match did.left {
            CleanupLeft::Nothing => "done",
            CleanupLeft::Branch => "folder-only",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Merged, MergedSeen>,
    ) -> Became<CleanupRemoved, CleanupFailure> {
        let (target, seen, press) = (cleared.target(), cleared.seen(), cleared.press());
        let free = || free_bytes(&seen.root).map(ByteSize::of);
        let free_before_bytes = free();
        let mut removed = Removed {
            press,
            root: seen.root.clone(),
            key: target.key.clone(),
            branch: target.branch.clone(),
            sha: seen.sha.clone(),
            worktree: seen.worktree.clone(),
            upstream: seen.upstream.clone(),
            is_branch_kept: false,
        };
        let not_done = || {
            self.last_removal.forget(press, &target.key);
            Became::NotDone(CleanupFailure::GitStopped)
        };
        self.last_removal.keep(removed.clone());

        if let Some(worktree) = &seen.worktree {
            match remove_worktree(&seen.root, worktree) {
                Became::Done(()) => {}
                Became::NotDone(()) => return not_done(),
                Became::Unknown => return Became::Unknown,
            }
        }
        let left = match &target.branch {
            None => CleanupLeft::Nothing,
            Some(name) => match delete_branch(name, seen) {
                Became::Done(()) => CleanupLeft::Nothing,
                Became::NotDone(()) if seen.worktree.is_none() => return not_done(),
                Became::NotDone(()) => CleanupLeft::Branch,
                Became::Unknown => return Became::Unknown,
            },
        };
        if left == CleanupLeft::Branch {
            removed.is_branch_kept = true;
            self.last_removal.keep(removed);
        }
        Became::Done(CleanupRemoved {
            left,
            free_before_bytes,
            free_after_bytes: free(),
        })
    }

    fn claims(targets: &[(Merged, MergedSeen)]) -> Vec<Claim> {
        let repository = targets
            .first()
            .map(|(_, seen)| Claim::repository(&seen.root));
        std::iter::once(Claim::act::<WorkStatusCleanup>())
            .chain(repository)
            .collect()
    }
}

pub(super) fn remove_worktree(root: &Path, worktree: &WorktreeTarget) -> Became<(), ()> {
    let path = worktree.arg();
    if worktree.stale_lock
        && !matches!(
            changed(root, &["worktree", "unlock", &path], || ()),
            Changed::Done
        )
    {
        return Became::NotDone(());
    }
    let now = || WorktreeNow::read(root, worktree);
    match changed(root, &["worktree", "remove", &path], now) {
        Changed::Done | Changed::CannotTell(WorktreeNow::Gone) => Became::Done(()),
        // Git says no before it deletes anything, and also once it could not delete everything.
        Changed::NotDone if now() != WorktreeNow::Between => Became::NotDone(()),
        Changed::NotDone | Changed::CannotTell(_) => Became::Unknown,
    }
}

/// Only while it still points at the sha that was judged.
fn delete_branch(name: &str, seen: &MergedSeen) -> Became<(), ()> {
    let reference = format!("refs/heads/{name}");
    let deleted = ["update-ref", "-d", &reference, &seen.sha];
    match changed(&seen.root, &deleted, || BranchNow::read(&seen.root, name)) {
        Changed::Done | Changed::CannotTell(BranchNow::Free) => {}
        Changed::NotDone => return Became::NotDone(()),
        Changed::CannotTell(BranchNow::At(_) | BranchNow::Unread) => return Became::Unknown,
    }
    if seen.upstream.is_some() {
        let section = format!("branch.{name}");
        // The branch is gone either way.
        let _ = changed(&seen.root, &["config", "--remove-section", &section], || ());
    }
    Became::Done(())
}

#[cfg(test)]
impl Merged {
    pub(super) fn of(root: &Path, branch: &str) -> Self {
        Self {
            root: root.to_path_buf(),
            key: format!("branch:{branch}"),
            branch: Some(branch.to_string()),
            fetch: FetchState::Fetched,
        }
    }
}
