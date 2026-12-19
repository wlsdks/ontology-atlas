//! The count of the checked-out working tree (`git ls-files -co --exclude-standard`), each file
//! classified and attributed, and the weeks from [`super::history`].
//!
//! Not built yet: a read fails with [`super::NOT_BUILT`].

use tauri::AppHandle;
use workaround_count::{WorkaroundProgress, WorkaroundReport};

use super::NOT_BUILT;

/// What counting keeps between reads while the app runs.
#[derive(Default)]
pub(crate) struct CountCache {}

/// Counts the repository that holds `vault_root`, sending the working tree's count and then each
/// week on `progress`.
pub(crate) fn read(
    _app: &AppHandle,
    _vault_root: &str,
    _progress: &dyn Fn(WorkaroundProgress),
) -> Result<WorkaroundReport, String> {
    Err(NOT_BUILT.to_string())
}
