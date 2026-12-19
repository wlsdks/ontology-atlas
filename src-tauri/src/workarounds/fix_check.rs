//! The check of a fix: a detached worktree of its base commit holding the check files the fix added
//! or changed (test files, lint configuration and lint rules), and the verdict from Atlas's recount
//! and the checking conversation's result line. Verdicts live only while the app runs.
//!
//! A fix is found from Git alone: the worktree under the app's `fix-worktrees` folder whose branch
//! is the fix's id, and its base the first commit the branch's reflog holds, where it was made. The
//! recount reads only the files the change touched, at the base commit and in the worktree as the
//! agent left it, committed or not.

mod changes;
mod ground;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};
use workaround_count::classify::classify_file;
use workaround_count::verdict::{self, check_kind, parse_check_line};
use workaround_count::{CheckPrepared, FixVerdict, WorkaroundFinding};

use super::briefs::{self, CheckBrief};

/// The verdicts judged while the app runs, by fix.
#[derive(Default)]
pub(crate) struct FixVerdicts {
    by_fix: Mutex<HashMap<String, FixVerdict>>,
}

impl FixVerdicts {
    /// The fix's verdict, if it was judged since the app started.
    #[expect(dead_code, reason = "the fix list reads it once it is built")]
    pub(crate) fn get(&self, fix_id: &str) -> Option<FixVerdict> {
        self.by_fix.lock().ok()?.get(fix_id).cloned()
    }

    fn keep(&self, fix_id: &str, verdict: &FixVerdict) {
        if let Ok(mut by_fix) = self.by_fix.lock() {
            by_fix.insert(fix_id.to_string(), verdict.clone());
        }
    }
}

/// Reads a file's workarounds; the app's is `classify_file`, a test's its own.
type Classify<'a> = &'a dyn Fn(&str, &str) -> Vec<WorkaroundFinding>;

fn fixes_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|folder| folder.join("fix-worktrees"))
        .map_err(|_| "worktree-failed:no-app-data".to_string())
}

pub(crate) fn prepare(app: &AppHandle, fix_id: &str) -> Result<CheckPrepared, String> {
    prepare_at(&fixes_root(app)?, fix_id)
}

pub(crate) fn judge(
    app: &AppHandle,
    fix_id: &str,
    check_line: Option<&str>,
) -> Result<FixVerdict, String> {
    let verdict = judge_at(&fixes_root(app)?, fix_id, check_line, &classify_file)?;
    app.state::<FixVerdicts>().keep(fix_id, &verdict);
    Ok(verdict)
}

/// The detached worktree of the base commit sits beside the fix's: `<branch-leaf>-base`.
fn base_worktree_of(worktree: &Path) -> PathBuf {
    let mut name = worktree.file_name().unwrap_or_default().to_os_string();
    name.push("-base");
    worktree.with_file_name(name)
}

/// The fix's check files, ready in a worktree of its base. With none there is nothing to run and no
/// worktree is made; the page judges at once.
fn prepare_at(fixes_root: &Path, fix_id: &str) -> Result<CheckPrepared, String> {
    let fix = ground::locate(fixes_root, fix_id)?;
    let changed = changes::changed_files(&fix.worktree, &fix.base_commit)?;
    let check_files = check_files(&fix.worktree, &changed);
    let base = base_worktree_of(&fix.worktree);
    if !check_files.is_empty() {
        ground::ready_base(&fix.worktree, &base, &fix.base_commit)?;
        changes::copy_into(&fix.worktree, &base, &check_files)?;
    }
    let base_worktree = base.to_string_lossy().into_owned();
    let worktree = fix.worktree.to_string_lossy().into_owned();
    let brief = briefs::check(&CheckBrief {
        base_worktree: &base_worktree,
        worktree: &worktree,
        branch: &fix.branch,
        check_files: &check_files,
    });
    Ok(CheckPrepared {
        fix_id: fix_id.to_string(),
        base_worktree,
        worktree,
        check_files,
        brief,
    })
}

/// Recounts the files the fix touched and judges it. A fix whose worktree is gone is judged so; the
/// base worktree goes once judged, since a new check prepares it again.
fn judge_at(
    fixes_root: &Path,
    fix_id: &str,
    check_line: Option<&str>,
    classify: Classify<'_>,
) -> Result<FixVerdict, String> {
    let fix = match ground::locate(fixes_root, fix_id) {
        Ok(fix) => fix,
        Err(code) if code == ground::WORKTREE_GONE => return Ok(FixVerdict::WorktreeGone),
        Err(code) => return Err(code),
    };
    let changed = changes::changed_files(&fix.worktree, &fix.base_commit)?;
    let check_files = check_files(&fix.worktree, &changed);
    let (before, after) = changes::recount(&fix.worktree, &fix.base_commit, &changed, classify);
    let line = check_line.and_then(parse_check_line);
    let judged = verdict::judge(&before, &after, &check_files, line.as_ref());
    ground::drop_base(&fix.worktree, &base_worktree_of(&fix.worktree));
    Ok(judged)
}

/// The changed files that are checks and still exist in the fix, in path order.
fn check_files(worktree: &Path, changed: &[String]) -> Vec<String> {
    changed
        .iter()
        .filter(|path| check_kind(path).is_some())
        .filter(|path| changes::regular_file(worktree, path).is_some())
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests;
