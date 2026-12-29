//! Where a merge landed and what it met there: another program may commit, or go to another branch, in the
//! moment before Git begins.

use std::fs;
use std::path::{Path, PathBuf};

use git_calls::runner::run_git;
use git_review::arriving::changed_on_disk;
use git_review::brought::Brought;
use shown_changes::held_files::{HeldFiles, readable};

use super::MergeWay;
use super::looking::Plan;
use crate::git_answers::commit_of;
use crate::here::{Here, Uncommitted};

/// Git's own log of what was checked out, up to where it reached before the press.
pub(super) struct Moves {
    /// `None` where this repository keeps none.
    log: Option<PathBuf>,
    until: usize,
}

pub(super) struct Landing {
    pub(super) before: String,
    pub(super) commit: String,
    pub(super) how: MergeWay,
    /// `None`: on the branch the person saw.
    pub(super) elsewhere: Option<Here>,
}

impl Moves {
    pub(super) fn so_far(top: &Path) -> Self {
        let place = run_git(top, &["rev-parse", "--git-path", "logs/HEAD"]);
        let place = place.ok().filter(|run| run.success);
        let log = place.map(|run| top.join(run.stdout.trim_end_matches(['\r', '\n'])));
        let until = log.as_ref().and_then(|log| fs::read(log).ok());
        Self {
            until: until.map_or(0, |all| all.len()),
            log,
        }
    }

    /// Where the merge of `plan` landed, if it did. `now` is what is checked out.
    pub(super) fn landing(&self, plan: &Plan, now: &Here) -> Option<Landing> {
        let top = plan.top.as_path();
        let is_ours = |commit: &str| {
            if plan.forwards {
                commit == plan.commit
            } else {
                commit_of(top, &format!("{commit}^2")) == Ok(Some(plan.commit.clone()))
            }
        };
        let how = if plan.forwards {
            MergeWay::Forward
        } else {
            MergeWay::Merge
        };
        let all = self.log.as_ref().and_then(|log| fs::read(log).ok());
        let mut on = plan.here.branch.clone();
        let added = all.as_deref().and_then(|all| all.get(self.until..));
        for line in added.unwrap_or_default().split(|byte| *byte == b'\n') {
            // `<before> <after> <who> <when>`, a tab, and what it was.
            let line = readable(line);
            let Some((moved, what)) = line.split_once('\t') else {
                continue;
            };
            let mut hashes = moved.split(' ').map(String::from);
            let (Some(before), Some(commit)) = (hashes.next(), hashes.next()) else {
                continue;
            };
            if let Some(gone) = what.strip_prefix("checkout: moving from ") {
                on = gone.rsplit_once(" to ").map(|(_, to)| to.to_string());
                // Else a commit is checked out alone.
                on = on.filter(|to| {
                    commit_of(top, &format!("refs/heads/{to}")).is_ok_and(|at| at.is_some())
                });
            } else if what.starts_with("merge ") && is_ours(&commit) {
                let elsewhere = (on != plan.here.branch).then(|| Here {
                    branch: on,
                    head: Some(commit.clone()),
                });
                return Some(Landing {
                    before,
                    commit,
                    how,
                    elsewhere,
                });
            }
        }
        // Without a log only the commit tells, on the branch that was seen.
        let commit = now.head.clone().filter(|commit| is_ours(commit))?;
        let before = if plan.forwards {
            plan.here.head.clone()
        } else {
            commit_of(top, &format!("{commit}^1")).ok().flatten()
        };
        (now.branch == plan.here.branch).then_some(Landing {
            before: before?,
            commit,
            how,
            elsewhere: None,
        })
    }
}

/// The files between the commits `from` and `to` that Git did not write or take away as `to` has them,
/// without those that were uncommitted `before`. Git ends well all the same. `None` where nobody could
/// look.
pub(super) fn not_written(
    top: &Path,
    before: &Uncommitted,
    from: &str,
    to: &str,
) -> Option<Vec<String>> {
    let went = Brought::of(top, from, to).ok()?;
    let mut found = went.names();
    let changed = changed_on_disk(top).ok()?;
    found.retain(|name| changed.contains(name));
    let held = HeldFiles::of(top);
    // One that stayed is a new file to Git, or an ignored one. The disk may know a renamed one by both names.
    let stayed = went.taken().filter(|name| {
        let stands = fs::symlink_metadata(held.path(name));
        stands.is_ok_and(|stands| !stands.is_dir()) && held.holds(name) == Ok(false)
    });
    found.extend(stayed.map(readable));
    let before = before.names();
    Some(
        found
            .into_iter()
            .filter(|name| !before.contains(name))
            .collect(),
    )
}
