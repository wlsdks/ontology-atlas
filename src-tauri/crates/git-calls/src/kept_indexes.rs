//! The indexes the app keeps for the questions its pages ask again and again.

use std::path::Path;
use std::sync::Arc;

use hardened_git::KeptIndexes;
use tauri::{AppHandle, Manager, Runtime};

/// The app holds one. Without a cache folder it is empty, and each question is asked of the
/// repository's own index.
#[derive(Clone, Default)]
pub struct PageIndexes(Option<Arc<KeptIndexes>>);

impl PageIndexes {
    /// They are kept inside the app's cache folder `cache`.
    pub fn inside(cache: &Path) -> Self {
        Self(Some(Arc::new(KeptIndexes::inside(
            cache.join("kept-indexes"),
        ))))
    }

    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let held = app.try_state::<Self>();
        held.map_or_default(|held| held.inner().clone())
    }

    /// As [`clear_kept_indexes`], for a test that has no window.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn clear(&self) {
        if let Some(kept) = self.kept() {
            kept.clear();
        }
    }

    pub(crate) fn kept(&self) -> Option<&KeptIndexes> {
        self.0.as_deref()
    }
}

/// Removes what a process left that was killed: an index names the files of its repository.
pub fn sweep_kept_indexes<R: Runtime>(app: &AppHandle<R>) {
    if let Some(kept) = PageIndexes::of(app).kept() {
        kept.sweep();
    }
}

/// Removes all of them. An index names the files of its repository, so it goes with a folder taken
/// off the list; those of the others are made anew at their next question.
pub fn clear_kept_indexes(app: &AppHandle) {
    if let Some(kept) = PageIndexes::of(app).kept() {
        kept.clear();
    }
}
