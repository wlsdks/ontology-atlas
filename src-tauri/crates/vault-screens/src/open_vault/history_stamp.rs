//! Whether history moved in a repository the open folder's notes are read against: a commit, a
//! checkout or a pull made anywhere on this computer, or a merge that stopped there, or an answer given on
//! the branch beside the default one. Such a move changes no note, so the folder's watcher never says it. The page asks every second or two and compares.
//!
//! The entries Git writes for a move are looked at by time and size, none is opened. A second
//! watcher was tried and dropped: on Linux Git's own reading of `HEAD` wakes it, and on Windows it
//! holds the repository's folder against a rename.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use command_pool::run_blocking;
use document_recheck::ASIDE_BRANCH;
use git_calls::code_sources::CodeSources;
use git_calls::worktree_places::{checkout_dir, common_dir};
use granted_vault::GrantedVault;

/// What Git writes in a checkout's own folder when its `HEAD` moves; `reftable` in a repository that
/// keeps its references so, and `MERGE_HEAD` while a merge is stopped.
const MOVED_WITH_HEAD: [&str; 4] = ["HEAD", "logs/HEAD", "reftable/tables.list", "MERGE_HEAD"];
/// Finding the repositories runs Git, so they are kept; one connected since is found after this.
const FIND_AGAIN_AFTER: Duration = Duration::from_secs(60);

struct Kept {
    root: PathBuf,
    entries: Vec<PathBuf>,
    found_at: Instant,
}

static KEPT: Mutex<Option<Kept>> = Mutex::new(None);

/// A text that differs once history moved; `None` for a folder in no repository and with none
/// connected.
#[tauri::command]
pub async fn vault_history_stamp(root_path: String) -> Result<Option<String>, String> {
    run_blocking(move || {
        let root = GrantedVault::named(&root_path)?;
        Ok(stamp_of(&entries(&root)))
    })
    .await
}

fn entries(root: &Path) -> Vec<PathBuf> {
    if let Ok(kept) = KEPT.lock()
        && let Some(kept) = kept.as_ref()
        && kept.root == root
        && kept.found_at.elapsed() < FIND_AGAIN_AFTER
    {
        return kept.entries.clone();
    }
    let found = entries_of(root);
    if let Ok(mut kept) = KEPT.lock() {
        *kept = Some(Kept {
            root: root.to_path_buf(),
            entries: found.clone(),
            found_at: Instant::now(),
        });
    }
    found
}

/// What Git writes for a move in each checkout the notes of `root` are read against, and for one of the
/// side branch, which every worktree shares.
fn entries_of(root: &Path) -> Vec<PathBuf> {
    let code = CodeSources::of_any(root);
    let entries = code.repositories().flat_map(|top| {
        let checkout = checkout_dir(top).into_iter();
        let own = checkout.flat_map(|folder| MOVED_WITH_HEAD.map(|name| folder.join(name)));
        let side = common_dir(top).map(|common| common.join("refs/heads").join(ASIDE_BRANCH));
        own.chain(side)
    });
    let mut found: Vec<PathBuf> = entries.collect();
    found.sort();
    found.dedup();
    found
}

fn stamp_of(entries: &[PathBuf]) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    let mut hasher = DefaultHasher::new();
    for path in entries {
        path.hash(&mut hasher);
        let entry = std::fs::symlink_metadata(path).ok();
        entry
            .map(|meta| (meta.modified().ok(), meta.len()))
            .hash(&mut hasher);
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
        let entries = entries_of(&notes);
        let mut last = stamp_of(&entries);
        assert!(last.is_some());
        for name in ["first.txt", "second.txt", "third.txt"] {
            commit(&folder, name);
            let now = stamp_of(&entries);
            assert_ne!(now, last, "{name}");
            last = now;
        }

        std::fs::write(folder.join("fourth.txt"), "4").unwrap();
        git(&folder, &["add", "fourth.txt"]);
        git(&folder, &["status"]);
        git(&folder, &["log"]);
        assert_eq!(stamp_of(&entries), last);

        git(&folder, &["checkout", "-q", "-b", "other"]);
        assert_ne!(stamp_of(&entries), last);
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
        let entries = entries_of(&folder);
        let before = stamp_of(&entries);

        git(&folder, &["merge", "-q", "--no-ff", "--no-commit", "side"]);
        let stopped = stamp_of(&entries);
        assert_ne!(stopped, before);
        git(&folder, &["merge", "--abort"]);
        assert_ne!(stamp_of(&entries), stopped);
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
        let entries = entries_of(&side);
        let before = stamp_of(&entries);

        commit(&main, "second.txt");
        assert_eq!(stamp_of(&entries), before);
        commit(&side, "third.txt");
        assert_ne!(stamp_of(&entries), before);
    }

    #[test]
    fn a_move_of_the_side_branch_moves_the_stamp_in_every_worktree() {
        let folder = TestFolder::canonical("history-aside");
        let main = folder.join("main");
        std::fs::create_dir(&main).unwrap();
        test_git_settings::repository(&main, &[]);
        commit(&main, "first.txt");
        commit(&main, "second.txt");
        git(&main, &["worktree", "add", "-q", "../side", "-b", "side"]);
        for checkout in [&main, &folder.join("side")] {
            let entries = entries_of(checkout);
            let before = stamp_of(&entries);
            git(&main, &["branch", ASIDE_BRANCH, "HEAD~1"]);
            let made = stamp_of(&entries);
            assert_ne!(made, before);
            git(&main, &["branch", "-f", ASIDE_BRANCH, "HEAD"]);
            assert_ne!(stamp_of(&entries), made);
            git(&main, &["branch", "-D", ASIDE_BRANCH]);
        }
    }

    #[test]
    fn a_folder_in_no_repository_has_no_stamp() {
        let folder = TestFolder::canonical("history-none");
        assert_eq!(stamp_of(&entries_of(&folder)), None);
    }
}
