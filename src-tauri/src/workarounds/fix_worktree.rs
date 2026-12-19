//! A fix's worktree and `atlas/fix-` branch under the app's data folder
//! (`fix-worktrees/<repo-name>-<hash8>/<branch-leaf>`), made from the checked-out commit so the
//! checkout's own status stays as it was. Git is the record of every fix.
//!
//! Not built yet: no fix starts, the list is empty, and discard and remove fail with
//! [`super::NOT_BUILT`].

use tauri::AppHandle;
use workaround_count::{FixRecord, FixStarted};

use super::NOT_BUILT;

/// What starting fixes keeps while the app runs.
#[derive(Default)]
pub(crate) struct FixStarts {}

pub(crate) fn start(
    _app: &AppHandle,
    _vault_root: &str,
    _place_id: &str,
    _shape: &str,
) -> Result<FixStarted, String> {
    Err(NOT_BUILT.to_string())
}

pub(crate) fn list(_app: &AppHandle, _vault_root: &str) -> Result<Vec<FixRecord>, String> {
    Ok(Vec::new())
}

pub(crate) fn discard(_app: &AppHandle, _fix_id: &str) -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

pub(crate) fn remove(_app: &AppHandle, _fix_id: &str) -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}
