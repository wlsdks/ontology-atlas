//! What a person sees of a merge while the branch is still dragged. It asks only what Git answers at
//! once; whether the merge would stop is [`super::looking`]'s, and may take long.

use std::path::Path;
use std::time::Duration;

use atlas_contract::{Count, wire};
use git_calls::runner::{file_names, run_git};
use granted_vault::AskedVault;

use super::looking::{MergeFrom, count, in_time, incoming};
use crate::act_failure::BranchActFailure;
use crate::here::{Here, require_nothing_unfinished, top_of};
use crate::refusal::{BranchRefusal, Halted};

const LONGEST: Duration = Duration::from_secs(5);

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct MergeCounts {
    pub(crate) here: Here,
    pub(crate) commit: String,
    /// The commits of the branch that the checked-out one lacks, merges among them. `null` where Git took
    /// too long.
    pub(crate) commits: Option<Count>,
    /// The files that branch changed since the two parted. The merge itself may write fewer, where both
    /// made the same change. `null` where Git took too long or the two share no commit.
    pub(crate) files: Option<Count>,
    pub(crate) left_from: LeftFrom,
    /// What stands against any merge of it: there is nothing to merge, or another act is under way.
    /// `null` says nothing of its files.
    pub(crate) against: Option<BranchRefusal>,
}

/// Where the branch was made, by the logs Git keeps on this computer alone. Commits do not tell it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LeftFrom {
    /// From the checked-out branch.
    Here,
    /// From another one, the checked-out one having left from it perhaps.
    Elsewhere,
    /// As for each branch of a remote.
    NotKnown,
}

pub(crate) fn counts(
    vault: &AskedVault,
    from: &MergeFrom,
) -> Result<MergeCounts, BranchActFailure> {
    let counted = || -> Result<_, Halted> {
        let top = top_of(vault)?;
        let here = Here::read(&top)?;
        let commit = from.tip(&top)?;
        let commits = incoming(&top, &here, &commit, LONGEST)?;
        let apart = format!("HEAD...{commit}");
        let changed = ["diff", "--name-only", "-z", "--no-renames", &apart, "--"];
        let files = in_time(LONGEST, || Ok(file_names(&top, &changed).ok()))?.flatten();
        let against = stands_against(&top, &here, from, commits)?;
        let left_from = match from {
            MergeFrom::Local { branch } => left_from(&top, &here, branch.as_str()),
            MergeFrom::Remote { .. } => LeftFrom::NotKnown,
        };
        Ok(MergeCounts {
            here,
            commit,
            commits,
            files: files.map(|files| count(files.len())),
            left_from,
            against,
        })
    };
    // Of a branch that is not there, nothing can be told.
    counted().map_err(|halted| match halted {
        Halted::Refused(_) => BranchActFailure::Changed,
        Halted::Failed(failure) => failure,
    })
}

fn stands_against(
    top: &Path,
    here: &Here,
    from: &MergeFrom,
    commits: Option<Count>,
) -> Result<Option<BranchRefusal>, Halted> {
    let look = || {
        here.head.as_ref().ok_or(BranchRefusal::NoCommit)?;
        here.branch.as_ref().ok_or(BranchRefusal::OnNoBranch)?;
        require_nothing_unfinished(top)?;
        if commits == Some(count(0)) {
            let branch = from.name();
            return Err(BranchRefusal::AlreadyIn { branch }.into());
        }
        Ok(())
    };
    match look() {
        Ok(()) => Ok(None),
        Err(Halted::Refused(why)) => Ok(Some(why)),
        Err(failed) => Err(failed),
    }
}

/// Git notes a new branch in its log, and the way to it in the one of `HEAD`.
fn left_from(top: &Path, here: &Here, branch: &str) -> LeftFrom {
    let Some(mine) = here.branch.as_deref() else {
        return LeftFrom::NotKnown;
    };
    if made_from(top, branch).as_deref() == Some(mine) {
        LeftFrom::Here
    } else if made_from(top, branch).is_some() || made_from(top, mine).as_deref() == Some(branch) {
        LeftFrom::Elsewhere
    } else {
        LeftFrom::NotKnown
    }
}

/// The branch from which `branch` was made, while it is still there under that name.
fn made_from(top: &Path, branch: &str) -> Option<String> {
    let log = moves(top, &[&format!("refs/heads/{branch}")])?;
    let (made, how) = log.last()?;
    let start = how.strip_prefix("branch: Created from ")?;
    let start = start.strip_prefix("refs/heads/").unwrap_or(start);
    let is_branch = |name: &str| {
        let full = format!("refs/heads/{name}");
        run_git(top, &["show-ref", "--verify", "--quiet", &full]).is_ok_and(|run| run.success)
    };
    if start != "HEAD" && is_branch(start) {
        return Some(start.to_string());
    }
    // Made and gone to in one step, as `git switch -c` does.
    let to = format!(" to {branch}");
    let went = moves(
        top,
        &["--fixed-strings", &format!("--grep-reflog={to}"), "HEAD"],
    )?;
    let (at, how) = went.iter().rfind(|(_, how)| how.ends_with(&to))?;
    let left = how
        .strip_prefix("checkout: moving from ")?
        .strip_suffix(&to)?;
    (at.abs_diff(*made) <= 2 && is_branch(left)).then(|| left.to_string())
}

/// When and how, the newest first.
fn moves(top: &Path, of: &[&str]) -> Option<Vec<(u64, String)>> {
    let ask = ["log", "-g", "--date=unix", "--format=%gd%x00%gs"];
    let log = run_git(top, &[&ask[..], of, &["--"]].concat()).ok()?;
    let one = |line: &str| {
        let (at, how) = line.split_once('\0')?;
        let at = at.rsplit_once("@{")?.1.strip_suffix('}')?;
        Some((at.parse().ok()?, how.to_string()))
    };
    log.stdout.lines().map(one).collect()
}
