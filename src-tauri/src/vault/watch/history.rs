//! Tells the page that history moved in a repository the open folder's notes are read against: a
//! commit, a checkout or a pull made anywhere on this computer. Such a move changes no note, so
//! `vault-changed` never says it. Only the entries Git writes for one are watched, and none is read.
//!
//! A repository connected while the folder is open is watched from the next time it is opened, and
//! one that cannot be watched is not reported: the page's own look each minute covers both.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use notify_debouncer_full::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{Config, DebounceEventResult, Debouncer, NoCache, new_debouncer_opt};

use crate::git::code_sources::CodeSources;
use crate::git::evidence::folder_history::repository_around;
use crate::work_status::checkout_dir;

pub(super) const HISTORY_MOVED_EVENT: &str = "vault-history-moved";

/// What Git writes in a checkout's own folder when its `HEAD` moves. `logs` is there for a first
/// commit, which makes it, and `reftable` for a repository that keeps its references so.
const MOVED_WITH_HEAD: [&str; 4] = ["HEAD", "logs", "logs/HEAD", "reftable/tables.list"];
/// Watched one level deep each: a recursive watch of `.git` would wake for every object.
const WATCHED_FOLDERS: [&str; 3] = ["", "logs", "reftable"];

type HistoryDebouncer = Debouncer<RecommendedWatcher, NoCache>;

/// The watch of the folder open last; holding it keeps it running.
#[derive(Default)]
pub(super) struct HistoryWatch {
    held: Mutex<Option<HistoryDebouncer>>,
}

impl HistoryWatch {
    /// Watches the repositories of the folder `root` in place of the last folder's. Runs Git, so
    /// never on a thread that draws.
    pub(super) fn follow(&self, root: &Path, on_moved: impl Fn() + Send + 'static) {
        let watching = watch_checkouts(&checkouts_of(root), on_moved);
        let previous = match self.held.lock() {
            Ok(mut held) => std::mem::replace(&mut *held, watching),
            Err(_) => return,
        };
        drop(previous);
    }
}

/// The Git folder of each checkout the notes of `root` are read against.
fn checkouts_of(root: &Path) -> BTreeSet<PathBuf> {
    let around = repository_around(root).ok();
    let code = CodeSources::of(root, around.as_deref().unwrap_or(root));
    around
        .as_deref()
        .into_iter()
        .chain(code.reached_folders())
        .filter_map(checkout_dir)
        .collect()
}

fn watch_checkouts(
    checkouts: &BTreeSet<PathBuf>,
    on_moved: impl Fn() + Send + 'static,
) -> Option<HistoryDebouncer> {
    let moving: Vec<PathBuf> = checkouts
        .iter()
        .flat_map(|checkout| MOVED_WITH_HEAD.map(|name| checkout.join(name)))
        .collect();
    let mut debouncer = new_debouncer_opt::<_, RecommendedWatcher, NoCache>(
        Config::default().with_timeout(Duration::from_millis(500)),
        move |result: DebounceEventResult| {
            let has_moved = result.is_ok_and(|events| {
                events.iter().any(|event| {
                    event.need_rescan() || event.paths.iter().any(|path| moving.contains(path))
                })
            });
            if has_moved {
                on_moved();
            }
        },
        NoCache,
    )
    .inspect_err(|error| log::info!("history is not watched: {:?}", error.kind))
    .ok()?;
    for checkout in checkouts {
        for folder in WATCHED_FOLDERS.map(|name| checkout.join(name)) {
            if folder.is_dir()
                && let Err(error) = debouncer.watch(&folder, RecursiveMode::NonRecursive)
            {
                log::info!("a repository's history is not watched: {:?}", error.kind);
            }
        }
    }
    Some(debouncer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;
    use std::sync::mpsc::{Receiver, channel};

    /// Long enough for a loaded computer; a test that passes waits only for the notice.
    const NOTICE: Duration = Duration::from_secs(20);
    const QUIET: Duration = Duration::from_millis(1_500);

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

    fn following(watch: &HistoryWatch, root: &Path) -> Receiver<()> {
        let (send, receive) = channel();
        watch.follow(root, move || {
            let _ = send.send(());
        });
        // What was written just before the watch began can still be told of.
        while receive.recv_timeout(QUIET).is_ok() {}
        receive
    }

    #[test]
    fn a_commit_is_told_of_and_a_staged_file_is_not() {
        let folder = TestFolder::canonical("history-commit");
        git(&folder, &["init", "-q"]);
        let notes = folder.join("docs");
        std::fs::create_dir(&notes).unwrap();
        let watch = HistoryWatch::default();
        let moved = following(&watch, &notes);

        commit(&folder, "first.txt");
        assert_eq!(
            moved.recv_timeout(NOTICE),
            Ok(()),
            "the first commit makes logs/"
        );
        while moved.recv_timeout(QUIET).is_ok() {}

        std::fs::write(folder.join("second.txt"), "2").unwrap();
        git(&folder, &["add", "second.txt"]);
        assert!(moved.recv_timeout(QUIET).is_err(), "nothing moved yet");
    }

    #[test]
    fn a_commit_in_a_worktree_that_was_there_is_told_of() {
        let folder = TestFolder::canonical("history-worktree");
        let main = folder.join("main");
        std::fs::create_dir(&main).unwrap();
        git(&main, &["init", "-q"]);
        commit(&main, "first.txt");
        git(&main, &["worktree", "add", "-q", "../side", "-b", "side"]);
        let side = folder.join("side");
        let watch = HistoryWatch::default();
        let moved = following(&watch, &side);

        commit(&side, "second.txt");
        assert_eq!(moved.recv_timeout(NOTICE), Ok(()));
        while moved.recv_timeout(QUIET).is_ok() {}

        commit(&main, "third.txt");
        assert!(
            moved.recv_timeout(QUIET).is_err(),
            "another checkout's commit"
        );
    }

    #[test]
    fn the_folder_left_behind_is_told_of_no_more() {
        let folder = TestFolder::canonical("history-left");
        for name in ["one", "two"] {
            std::fs::create_dir(folder.join(name)).unwrap();
            git(&folder.join(name), &["init", "-q"]);
            commit(&folder.join(name), "first.txt");
        }
        let watch = HistoryWatch::default();
        let left = following(&watch, &folder.join("one"));
        let open = following(&watch, &folder.join("two"));
        commit(&folder.join("one"), "second.txt");
        assert!(left.recv_timeout(QUIET).is_err());
        assert!(open.recv_timeout(QUIET).is_err());
    }
}
