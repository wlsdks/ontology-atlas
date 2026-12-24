//! Removing a plan's items one at a time, and putting them back. Each act is logged first, re-checked
//! against a fresh read, and never forced: `git worktree remove` without `--force`, and a branch
//! deleted only while it still points at the checked sha.

use std::path::Path;

use serde::Serialize;

use super::act_log::ActLog;
use super::now::{BranchNow, FolderNow};
use super::plan::{Census, FetchState, Holder, Item, KeptReason, Plan, Verdict, recheck};
use crate::git::{Changed, changed};

/// What the dialog draws, item by item. Keys are the plan's item keys.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "event", rename_all = "camelCase")]
pub(crate) enum CleanupEvent {
    Removing {
        key: String,
    },
    Removed {
        key: String,
        sha: String,
    },
    Gone {
        key: String,
    },
    Kept {
        key: String,
        reason: KeptReason,
    },
    /// Bytes this disk gained over the run, when both readings exist.
    Finished {
        freed: Option<u64>,
    },
    PuttingBack {
        key: String,
    },
    PutBack {
        key: String,
    },
    /// `name` is the branch or folder name that is taken now.
    NotPutBack {
        key: String,
        name: String,
    },
    PutBackFinished {
        count: usize,
    },
}

/// What a run removed of one item, so Put back recreates only that.
#[derive(Debug, Clone)]
pub(super) struct Removal {
    item: Item,
    worktree_removed: bool,
    branch_deleted: bool,
}

/// What the run needs from outside: a fresh process listing for each re-check.
pub(super) struct RunInputs<'a> {
    pub(super) holders: &'a dyn Fn() -> Option<Vec<Holder>>,
    pub(super) log: &'a ActLog,
    /// Skips the re-check; only a test turns it off, to prove it is what keeps a changed item.
    pub(super) recheck: bool,
}

/// The log's words for a branch after a run that was ended on the way.
fn branch_after(root: &Path, name: &str) -> &'static str {
    match BranchNow::read(root, name) {
        BranchNow::Free => "unknown, not there",
        BranchNow::At(_) => "unknown, still there",
        BranchNow::Unread => "unknown",
    }
}

fn folder_after(path: &Path) -> &'static str {
    match FolderNow::read(path) {
        FolderNow::Free => "unknown, not there",
        FolderNow::Taken => "unknown, still there",
        FolderNow::Unread => "unknown",
    }
}

/// Makes one change between its two lines of the log, and only once the first is written. True only
/// for a change that Git says it made.
fn logged(
    log: &ActLog,
    action: &str,
    item: &Item,
    change: impl FnOnce() -> Changed<&'static str>,
) -> bool {
    let line = |result| log.write(action, item.branch.as_deref(), &item.sha, result);
    if line("start").is_err() {
        return false;
    }
    let ended = change();
    let _ = line(match ended {
        Changed::Done => "done",
        Changed::NotDone => "failed",
        Changed::CannotTell(now) => now,
    });
    matches!(ended, Changed::Done)
}

/// What the branch follows on origin; a branch without it is still whole.
fn set_config(root: &Path, args: &[&str]) {
    let _ = changed(root, args, || ());
}

fn path_arg(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\")
        .map(str::to_owned)
        .unwrap_or(text)
}

fn free_bytes(root: &Path) -> Option<u64> {
    let stats = rustix::fs::statvfs(root).ok()?;
    Some(stats.f_bavail.saturating_mul(stats.f_frsize))
}

/// Removes each item in order. A re-check that finds the item changed keeps it; a Git refusal
/// keeps it; the rest go on.
pub(super) fn run(
    plan: &Plan,
    inputs: &RunInputs<'_>,
    emit: &mut dyn FnMut(CleanupEvent),
) -> Vec<Removal> {
    let before = free_bytes(&plan.root);
    let mut removals = Vec::new();
    for item in &plan.remove {
        emit(CleanupEvent::Removing {
            key: item.key.clone(),
        });
        if inputs.recheck {
            match fresh_verdict(plan, item, inputs) {
                Fresh::Same => {}
                Fresh::Gone => {
                    emit(CleanupEvent::Gone {
                        key: item.key.clone(),
                    });
                    continue;
                }
                Fresh::Changed => {
                    emit(kept(item, KeptReason::Changed));
                    continue;
                }
            }
        }
        let removal = remove(&plan.root, item, inputs.log);
        let done = removal.worktree_removed || removal.branch_deleted;
        let whole = item.worktree.is_none() || removal.worktree_removed;
        let branch_whole = item.branch.is_none() || removal.branch_deleted;
        emit(if whole && branch_whole {
            CleanupEvent::Removed {
                key: item.key.clone(),
                sha: item.sha.clone(),
            }
        } else {
            kept(item, KeptReason::GitStopped)
        });
        if done {
            removals.push(removal);
        }
    }
    let after = free_bytes(&plan.root);
    emit(CleanupEvent::Finished {
        freed: before
            .zip(after)
            .map(|(before, after)| after.saturating_sub(before)),
    });
    removals
}

fn kept(item: &Item, reason: KeptReason) -> CleanupEvent {
    CleanupEvent::Kept {
        key: item.key.clone(),
        reason,
    }
}

enum Fresh {
    Same,
    Gone,
    Changed,
}

/// The item read again: same head, same `origin/<base>`, and still removable.
fn fresh_verdict(plan: &Plan, item: &Item, inputs: &RunInputs<'_>) -> Fresh {
    let fetch = match plan.fetch.state {
        FetchState::NoRemote => FetchState::NoRemote,
        _ => FetchState::Fetched,
    };
    let Ok(census) = Census::read(&plan.root, (inputs.holders)(), fetch) else {
        return Fresh::Changed;
    };
    if census.base_sha() != plan.base_sha {
        return Fresh::Changed;
    }
    match recheck(&census, &item.key) {
        None => Fresh::Gone,
        Some((now, Verdict::Remove)) if now.sha == item.sha && now.worktree == item.worktree => {
            Fresh::Same
        }
        Some(_) => Fresh::Changed,
    }
}

fn remove(root: &Path, item: &Item, log: &ActLog) -> Removal {
    let mut removal = Removal {
        item: item.clone(),
        worktree_removed: false,
        branch_deleted: false,
    };
    if let Some(target) = &item.worktree {
        let path = path_arg(&target.path);
        let on_the_worktree = |args: &[&str]| changed(root, args, || folder_after(&target.path));
        if target.stale_lock
            && !logged(log, "unlock-worktree", item, || {
                on_the_worktree(&["worktree", "unlock", &path])
            })
        {
            return removal;
        }
        removal.worktree_removed = logged(log, "remove-worktree", item, || {
            on_the_worktree(&["worktree", "remove", &path])
        });
        if !removal.worktree_removed {
            return removal;
        }
    }
    if let Some(name) = &item.branch {
        let reference = format!("refs/heads/{name}");
        removal.branch_deleted = logged(log, "delete-branch", item, || {
            changed(root, &["update-ref", "-d", &reference, &item.sha], || {
                branch_after(root, name)
            })
        });
        if removal.branch_deleted && item.upstream.is_some() {
            set_config(
                root,
                &["config", "--remove-section", &format!("branch.{name}")],
            );
        }
    }
    removal
}

/// Recreates each branch at its sha, then each worktree at its path, last removed first. A name or
/// folder taken meanwhile is skipped and named.
pub(super) fn put_back(
    root: &Path,
    removals: &[Removal],
    log: &ActLog,
    emit: &mut dyn FnMut(CleanupEvent),
) {
    let mut count = 0;
    for removal in removals.iter().rev() {
        let item = &removal.item;
        let branch = item.branch.as_deref();
        emit(CleanupEvent::PuttingBack {
            key: item.key.clone(),
        });
        let taken = |name: String| CleanupEvent::NotPutBack {
            key: item.key.clone(),
            name,
        };
        if let (true, Some(name)) = (removal.branch_deleted, branch) {
            let reference = format!("refs/heads/{name}");
            let created = logged(log, "put-back-branch", item, || {
                changed(root, &["update-ref", &reference, &item.sha, ""], || {
                    branch_after(root, name)
                })
            });
            if !created {
                emit(taken(name.to_string()));
                continue;
            }
            if let Some((remote, merge)) = &item.upstream {
                set_config(root, &["config", &format!("branch.{name}.remote"), remote]);
                set_config(root, &["config", &format!("branch.{name}.merge"), merge]);
            }
        }
        if let (true, Some(target)) = (removal.worktree_removed, &item.worktree) {
            let folder = target
                .path
                .file_name()
                .map_or_default(|name| name.to_string_lossy().into_owned());
            if std::fs::symlink_metadata(&target.path).is_ok() {
                emit(taken(folder));
                continue;
            }
            let path = path_arg(&target.path);
            let added = logged(log, "put-back-worktree", item, || {
                let args = match branch {
                    Some(name) => ["worktree", "add", "-q", &path, name].to_vec(),
                    None => ["worktree", "add", "-q", "--detach", &path, &item.sha].to_vec(),
                };
                changed(root, &args, || folder_after(&target.path))
            });
            if !added {
                emit(taken(folder));
                continue;
            }
        }
        count += 1;
        emit(CleanupEvent::PutBack {
            key: item.key.clone(),
        });
    }
    emit(CleanupEvent::PutBackFinished { count });
}
