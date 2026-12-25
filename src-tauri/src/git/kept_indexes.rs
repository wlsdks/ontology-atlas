//! The indexes the app keeps for the questions its pages ask again and again.

use std::path::Path;
use std::sync::Arc;

use hardened_git::KeptIndexes;
use tauri::{AppHandle, Manager, Runtime};

/// The app holds one. Without a cache folder it is empty, and each question is asked of the
/// repository's own index.
#[derive(Clone, Default)]
pub(crate) struct PageIndexes(Option<Arc<KeptIndexes>>);

impl PageIndexes {
    /// They are kept inside the app's cache folder `cache`.
    pub(crate) fn inside(cache: &Path) -> Self {
        Self(Some(Arc::new(KeptIndexes::inside(
            cache.join("kept-indexes"),
        ))))
    }

    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let held = app.try_state::<Self>();
        held.map_or_default(|held| held.inner().clone())
    }

    pub(super) fn kept(&self) -> Option<&KeptIndexes> {
        self.0.as_deref()
    }
}

/// Removes what a process left that was killed: an index names the files of its repository.
pub(crate) fn sweep_kept_indexes<R: Runtime>(app: &AppHandle<R>) {
    if let Some(kept) = PageIndexes::of(app).kept() {
        kept.sweep();
    }
}

/// Removes all of them. An index names the files of its repository, so it goes with a folder taken
/// off the list; those of the others are made anew at their next question.
pub(crate) fn clear_kept_indexes(app: &AppHandle) {
    if let Some(kept) = PageIndexes::of(app).kept() {
        kept.clear();
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::fs;

    use super::*;
    use crate::git::repository_changes::{changed_file_count, repository_changes};
    use crate::git::repository_files::Listing;
    use crate::git::test_support::Scratch;

    #[test]
    fn what_a_killed_process_left_goes_as_the_app_starts() {
        const NO_PROCESS: &str = "2147483647";
        let app = tauri::test::mock_app();
        let cache = crate::test_folder::TestFolder::new("cache");
        let left = cache.join("kept-indexes").join(NO_PROCESS);
        fs::create_dir_all(&left).expect("a folder");
        fs::write(left.join("0.index"), "names").expect("an index");
        app.manage(PageIndexes::inside(&cache));
        sweep_kept_indexes(app.handle());
        assert!(!left.exists(), "nobody asked anything yet");
    }

    #[test]
    fn only_the_changed_files_a_page_shows_come_from_one() {
        let scratch = Scratch::new("kept-indexes");
        fs::write(scratch.work.join("one.md"), "another").expect("an edit");
        fs::write(scratch.work.join("two.md"), "two").expect("a new file");
        let cache = crate::test_folder::TestFolder::new("cache");
        let of_this_process = cache
            .join("kept-indexes")
            .join(std::process::id().to_string());
        let shown = |indexes: &PageIndexes| {
            let changes = repository_changes(&scratch.vault(), indexes).expect("the changes");
            serde_json::json!(changes)["rows"].clone()
        };

        let none = PageIndexes::default();
        let rows = shown(&none);
        assert_eq!(rows.as_array().map(Vec::len), Some(2));
        assert_eq!(changed_file_count(&scratch.vault(), &none), Some(2));
        let asks: [fn(&str, &PageIndexes) -> bool; 2] = [
            |vault, indexes| repository_changes(vault, indexes).is_ok(),
            |vault, indexes| changed_file_count(vault, indexes).is_some(),
        ];
        for ask in asks {
            let indexes = PageIndexes::inside(&cache);
            assert_eq!(
                Listing::read(&scratch.work).expect("a listing").files.len(),
                2
            );
            assert!(!of_this_process.exists(), "a step that changes files");
            assert!(ask(&scratch.vault(), &indexes));
            let kept = fs::read_dir(&of_this_process).expect("the folder");
            assert_eq!(kept.count(), 1);
            assert_eq!(shown(&indexes), rows);
            assert_eq!(changed_file_count(&scratch.vault(), &indexes), Some(2));
            indexes.kept().expect("a cache folder").clear();
        }
    }
}
