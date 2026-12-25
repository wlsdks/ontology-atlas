//! Whether history moved in a repository the open folder's notes are read against: a commit, a
//! checkout or a pull made anywhere on this computer, or a merge that stopped there. Such a move changes no note, so the folder's
//! watcher never says it. The page asks every second or two and compares.
//!
//! The entries Git writes for a move are looked at by time and size, none is opened. A second
//! watcher was tried and dropped: on Linux Git's own reading of `HEAD` wakes it, and on Windows it
//! holds the repository's folder against a rename.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use command_pool::run_blocking;
use git_calls::code_sources::CodeSources;
use git_calls::worktree_places::checkout_dir;
use granted_vault::GrantedVault;

/// What Git writes in a checkout's own folder when its `HEAD` moves; `reftable` in a repository that
/// keeps its references so, and `MERGE_HEAD` while a merge is stopped.
const MOVED_WITH_HEAD: [&str; 4] = ["HEAD", "logs/HEAD", "reftable/tables.list", "MERGE_HEAD"];
/// Finding the repositories runs Git, so they are kept; one connected since is found after this.
const FIND_AGAIN_AFTER: Duration = Duration::from_secs(60);

struct Kept {
    root: PathBuf,
    checkouts: Vec<PathBuf>,
    found_at: Instant,
}

static KEPT: Mutex<Option<Kept>> = Mutex::new(None);

/// A text that differs once history moved; `None` for a folder in no repository and with none
/// connected.
#[tauri::command]
pub async fn vault_history_stamp(root_path: String) -> Result<Option<String>, String> {
    run_blocking(move || {
        let root = GrantedVault::named(&root_path)?;
        Ok(stamp_of(&checkouts(&root)))
    })
    .await
}

fn checkouts(root: &Path) -> Vec<PathBuf> {
    if let Ok(kept) = KEPT.lock()
        && let Some(kept) = kept.as_ref()
        && kept.root == root
        && kept.found_at.elapsed() < FIND_AGAIN_AFTER
    {
        return kept.checkouts.clone();
    }
    let found = checkouts_of(root);
    if let Ok(mut kept) = KEPT.lock() {
        *kept = Some(Kept {
            root: root.to_path_buf(),
            checkouts: found.clone(),
            found_at: Instant::now(),
        });
    }
    found
}

/// The Git folder of each checkout the notes of `root` are read against.
fn checkouts_of(root: &Path) -> Vec<PathBuf> {
    let code = CodeSources::of_any(root);
    let mut found: Vec<PathBuf> = code.repositories().filter_map(checkout_dir).collect();
    found.sort();
    found.dedup();
    found
}

fn stamp_of(checkouts: &[PathBuf]) -> Option<String> {
    if checkouts.is_empty() {
        return None;
    }
    let mut hasher = DefaultHasher::new();
    for checkout in checkouts {
        checkout.hash(&mut hasher);
        for name in MOVED_WITH_HEAD {
            let entry = std::fs::symlink_metadata(checkout.join(name)).ok();
            entry
                .map(|meta| (meta.modified().ok(), meta.len()))
                .hash(&mut hasher);
        }
    }
    Some(format!("{:016x}", hasher.finish()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_folder::TestFolder;

    fn git(at: &Path, arguments: &[&str]) {
        let output = std::process::Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@t"])
            .args(["-c", "commit.gpgsign=false"])
            .args(arguments)
            .current_dir(at)
            .output()
            .expect("git runs");
        assert!(output.status.success(), "{arguments:?}: {output:?}");
    }

    fn commit(at: &Path, name: &str) {
        std::fs::write(at.join(name), name).unwrap();
        git(at, &["add", name]);
        git(at, &["commit", "-q", "-m", name]);
    }

    #[test]
    fn every_commit_and_checkout_moves_the_stamp_and_reading_or_staging_does_not() {
        let folder = TestFolder::canonical("history-commit");
        test_git_settings::repository(&folder, &[]);
        let notes = folder.join("docs");
        std::fs::create_dir(&notes).unwrap();
        let checkouts = checkouts_of(&notes);
        let mut last = stamp_of(&checkouts);
        assert!(last.is_some());
        for name in ["first.txt", "second.txt", "third.txt"] {
            commit(&folder, name);
            let now = stamp_of(&checkouts);
            assert_ne!(now, last, "{name}");
            last = now;
        }

        std::fs::write(folder.join("fourth.txt"), "4").unwrap();
        git(&folder, &["add", "fourth.txt"]);
        git(&folder, &["status"]);
        git(&folder, &["log"]);
        assert_eq!(stamp_of(&checkouts), last);

        git(&folder, &["checkout", "-q", "-b", "other"]);
        assert_ne!(stamp_of(&checkouts), last);
    }

    #[test]
    fn a_merge_that_stops_moves_the_stamp_and_so_does_its_abort() {
        let folder = TestFolder::canonical("history-merge");
        git(&folder, &["init", "-q", "-b", "main"]);
        commit(&folder, "first.txt");
        git(&folder, &["checkout", "-q", "-b", "side"]);
        commit(&folder, "side.txt");
        git(&folder, &["checkout", "-q", "main"]);
        commit(&folder, "main.txt");
        let checkouts = checkouts_of(&folder);
        let before = stamp_of(&checkouts);

        git(&folder, &["merge", "-q", "--no-ff", "--no-commit", "side"]);
        let stopped = stamp_of(&checkouts);
        assert_ne!(stopped, before);
        git(&folder, &["merge", "--abort"]);
        assert_ne!(stamp_of(&checkouts), stopped);
    }

    #[test]
    fn a_worktree_is_told_of_its_own_commit_and_not_of_another_checkout_s() {
        let folder = TestFolder::canonical("history-worktree");
        let main = folder.join("main");
        std::fs::create_dir(&main).unwrap();
        test_git_settings::repository(&main, &[]);
        commit(&main, "first.txt");
        git(&main, &["worktree", "add", "-q", "../side", "-b", "side"]);
        let side = folder.join("side");
        let checkouts = checkouts_of(&side);
        let before = stamp_of(&checkouts);

        commit(&main, "second.txt");
        assert_eq!(stamp_of(&checkouts), before);
        commit(&side, "third.txt");
        assert_ne!(stamp_of(&checkouts), before);
    }

    #[test]
    fn a_folder_in_no_repository_has_no_stamp() {
        let folder = TestFolder::canonical("history-none");
        assert_eq!(stamp_of(&checkouts_of(&folder)), None);
    }
}
