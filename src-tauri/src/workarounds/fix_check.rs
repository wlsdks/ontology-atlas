//! The check of a fix: a detached worktree of its base commit holding the check files the fix added
//! or changed (test files, lint configuration and lint rules), and the verdict from Atlas's recount
//! and the checking conversation's result line. Verdicts live only while the app runs.
//!
//! A fix is found by the fix list's own lookup ([`super::fix_worktree::located`]), its base the
//! commit the branch records it was made from. Before either step every conversation of the fix
//! ends; the recount then reads only the files the change touched, at the base commit and at the
//! commit Atlas made of the fix, from Git's objects, never from a worktree an agent wrote in.

mod changes;
mod ground;
mod staging;
mod unsaved;

pub(super) use unsaved::{Uncommitted, changed_by_the_check, commits_of_no_branch, uncommitted};

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use act_door::Turn;
use tauri::{AppHandle, Manager};
use workaround_count::verdict::{self, check_kind, parse_check_line};
use workaround_count::{CheckPrepared, FixVerdict, WorkaroundFinding};

use super::briefs::{self, CheckBrief, Install};
use super::fix_worktree::{FixStarts, WORKTREE_GONE, end_fix_conversations, fixes_root};

/// The verdicts judged while the app runs, by fix.
#[derive(Default)]
pub(crate) struct FixVerdicts {
    by_fix: Mutex<HashMap<String, FixVerdict>>,
}

impl FixVerdicts {
    /// The fix's verdict, if it was judged since the app started.
    pub(crate) fn get(&self, fix_id: &str) -> Option<FixVerdict> {
        self.by_fix.lock().ok()?.get(fix_id).cloned()
    }

    /// A new fix may take the name of one that is gone.
    pub(super) fn forget(&self, fix_id: &str) {
        if let Ok(mut by_fix) = self.by_fix.lock() {
            by_fix.remove(fix_id);
        }
    }

    pub(super) fn keep(&self, fix_id: &str, verdict: &FixVerdict) {
        if let Ok(mut by_fix) = self.by_fix.lock() {
            by_fix.insert(fix_id.to_string(), verdict.clone());
        }
    }
}

/// Reads a file's workarounds; the app's is `in_written_code`, a test's its own.
type Classify<'a> = &'a dyn Fn(&str, &str) -> Vec<WorkaroundFinding>;

pub(crate) fn prepare(app: &AppHandle, turn: &Turn, fix_id: &str) -> Result<CheckPrepared, String> {
    let starts = app.state::<FixStarts>();
    end_fix_conversations(app, fix_id)?;
    prepare_at(turn, &starts, &fixes_root(app)?, fix_id)
}

/// Changes nothing of the repository: [`drop_base`] does, after it.
pub(crate) fn judge(
    app: &AppHandle,
    fix_id: &str,
    check_line: Option<&str>,
) -> Result<FixVerdict, String> {
    let starts = app.state::<FixStarts>();
    end_fix_conversations(app, fix_id)?;
    let verdict = judge_at(
        &starts,
        &fixes_root(app)?,
        fix_id,
        check_line,
        &super::count::in_written_code,
    )?;
    app.state::<FixVerdicts>().keep(fix_id, &verdict);
    Ok(verdict)
}

/// The check's worktree goes once judged. One that stays goes with the next check or with the fix.
pub(crate) fn drop_base(app: &AppHandle, turn: &Turn, fix_id: &str) {
    let starts = app.state::<FixStarts>();
    let fix = fixes_root(app).and_then(|root| ground::locate(&starts, &root, fix_id));
    if let Ok(fix) = fix {
        ground::drop_base(turn, &fix);
    }
}

/// The fix's changes committed on its branch (`ground::commit`), then its check files, as that
/// commit holds them, ready in a worktree of its base. With none there is nothing to run and no
/// worktree is made; the page judges at once.
fn prepare_at(
    turn: &Turn,
    starts: &FixStarts,
    fixes_root: &Path,
    fix_id: &str,
) -> Result<CheckPrepared, String> {
    let fix = ground::locate(starts, fixes_root, fix_id)?;
    let (tip, left_out) = ground::commit(turn, &fix)?;
    let changed = changes::changed_files(&fix.repo_root, &fix.base_commit, &tip)?;
    let check_files = check_files(&changed);
    let base_worktree = if check_files.is_empty() {
        String::new()
    } else {
        let base = ground::ready_base(turn, &fix)?;
        changes::fill_base(turn, &fix.repo_root, &base, &tip, &check_files)?;
        base.to_string_lossy().into_owned()
    };
    let worktree = fix.worktree.to_string_lossy().into_owned();
    let brief = briefs::check(&CheckBrief {
        base_worktree: &base_worktree,
        worktree: &worktree,
        branch: &fix.branch,
        check_files: &check_files,
        install: Install::of(&fix.worktree),
    });
    Ok(CheckPrepared {
        fix_id: fix_id.to_string(),
        base_worktree,
        worktree,
        check_files,
        brief,
        left_out,
    })
}

/// Recounts the files the fix's commit touched and judges it; what the worktree holds since is not
/// read. A fix whose worktree is gone is judged so.
fn judge_at(
    starts: &FixStarts,
    fixes_root: &Path,
    fix_id: &str,
    check_line: Option<&str>,
    classify: Classify<'_>,
) -> Result<FixVerdict, String> {
    let fix = match ground::locate(starts, fixes_root, fix_id) {
        Ok(fix) => fix,
        Err(code) if code == WORKTREE_GONE => return Ok(FixVerdict::WorktreeGone),
        Err(code) => return Err(code),
    };
    let tip = ground::tip(&fix)?;
    let changed = changes::changed_files(&fix.repo_root, &fix.base_commit, &tip)?;
    let check_files = check_files(&changed);
    let (before, after) =
        changes::recount(&fix.repo_root, &fix.base_commit, &tip, &changed, classify)?;
    let line = check_line.and_then(parse_check_line);
    Ok(verdict::judge(&before, &after, &check_files, line.as_ref()))
}

/// The changed files that are checks and ordinary files in the fix's commit, in path order.
fn check_files(changed: &[changes::Changed]) -> Vec<String> {
    changed
        .iter()
        .filter(|file| file.regular_after && check_kind(&file.path).is_some())
        .map(|file| file.path.clone())
        .collect()
}

#[cfg(test)]
mod tests;
