//! The check's thread, its store under the app's data folder, and the answers to the page.

use super::contract::ImproveState;
use std::path::Path;

/// Improve's state for `repo_root` from the store under `app_data`; never reads a config home.
pub fn state(_app_data: &Path, _repo_root: &Path) -> ImproveState {
    ImproveState::default()
}
