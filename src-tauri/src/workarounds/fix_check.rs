//! The check of a fix: a detached worktree of its base commit holding the test files the fix added
//! or changed, and the verdict from Atlas's recount and the checking conversation's result line.
//! Verdicts live only while the app runs.
//!
//! Not built yet: both fail with [`super::NOT_BUILT`].

use tauri::AppHandle;
use workaround_count::{CheckPrepared, FixVerdict};

use super::NOT_BUILT;

/// The verdicts judged while the app runs, by fix.
#[derive(Default)]
pub(crate) struct FixVerdicts {}

pub(crate) fn prepare(_app: &AppHandle, _fix_id: &str) -> Result<CheckPrepared, String> {
    Err(NOT_BUILT.to_string())
}

pub(crate) fn judge(
    _app: &AppHandle,
    _fix_id: &str,
    _check_line: Option<&str>,
) -> Result<FixVerdict, String> {
    Err(NOT_BUILT.to_string())
}
