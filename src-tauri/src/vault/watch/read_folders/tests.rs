use std::collections::BTreeSet;
use std::fs;
use std::path::Path;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use notify_debouncer_full::DebounceEventResult;

use super::{RunningWatcher, run_watcher};
use crate::test_folder::TestFolder;

/// Far past the debounce, for a busy computer.
const LONGEST_WAIT: Duration = Duration::from_secs(20);

struct Listening {
    root: TestFolder,
    watcher: RunningWatcher,
    answers: Receiver<DebounceEventResult>,
}

fn vault(folders: &[&str]) -> TestFolder {
    let root = TestFolder::canonical("read-folders");
    for folder in folders {
        fs::create_dir_all(root.join(folder)).unwrap();
    }
    root
}

fn listen(root: TestFolder) -> Listening {
    let (tell, answers) = channel();
    let watcher = run_watcher(&root, move |answer| {
        let _ = tell.send(answer);
    })
    .unwrap();
    Listening {
        root,
        watcher,
        answers,
    }
}

impl Listening {
    fn write(&self, file: &str) {
        let file = self.root.join(file);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "# A note").unwrap();
    }

    /// Every path told until `last` is, below the root.
    fn told_until(&self, last: &str) -> BTreeSet<String> {
        let until = Instant::now() + LONGEST_WAIT;
        let mut told = BTreeSet::new();
        while !told.contains(last) {
            let left = until.saturating_duration_since(Instant::now());
            let answer = self.answers.recv_timeout(left);
            let events = answer
                .unwrap_or_else(|_| panic!("{last} was not told, only {told:?}"))
                .unwrap();
            let paths = events.iter().flat_map(|event| &event.paths);
            told.extend(paths.filter_map(|path| self.below(path)));
        }
        told
    }

    fn below(&self, path: &Path) -> Option<String> {
        let below = path.strip_prefix(&self.root).ok()?;
        Some(below.to_str()?.to_string())
    }

    fn watched(&self) -> Vec<String> {
        let watched = self.watcher.watched.lock().unwrap();
        let folders = &watched.as_ref().unwrap().folders.watched;
        folders.iter().filter_map(|path| self.below(path)).collect()
    }
}

#[test]
fn only_the_folders_the_app_reads_are_watched() {
    let root = vault(&[
        "notes/deep",
        "sources",
        "node_modules/pkg/lib",
        "dist/assets",
        ".git/objects/ab",
        ".claude/skills",
        ".codex/sessions",
        ".ontology-atlas/records/one",
        "target/debug/deps",
    ]);
    fs::write(root.join("target/CACHEDIR.TAG"), "").unwrap();
    std::os::unix::fs::symlink(root.join("notes"), root.join("linked")).unwrap();
    assert_eq!(
        listen(root).watched(),
        [
            "",
            ".codex",
            ".ontology-atlas",
            ".ontology-atlas/records",
            ".ontology-atlas/records/one",
            "notes",
            "notes/deep",
            "sources",
            "target",
        ]
    );
}

#[test]
fn what_a_build_or_git_writes_is_not_told() {
    let vault = listen(vault(&["notes", "node_modules/pkg", ".git"]));
    for file in ["node_modules/pkg/README.md", ".git/index", "notes/a.md"] {
        vault.write(file);
    }
    let told = vault.told_until("notes/a.md");
    assert!(
        told.iter().all(|path| path.starts_with("notes")),
        "{told:?}"
    );
}

#[test]
fn a_folder_made_renamed_or_made_again_is_followed() {
    let vault = listen(vault(&["notes"]));
    vault.write("made/in/one/go.md");
    vault.told_until("made");
    vault.write("made/in/one/later.md");
    vault.told_until("made/in/one/later.md");

    fs::rename(vault.root.join("made"), vault.root.join("notes/moved")).unwrap();
    vault.told_until("notes/moved");
    assert_eq!(
        vault.watched(),
        [
            "",
            "notes",
            "notes/moved",
            "notes/moved/in",
            "notes/moved/in/one"
        ]
    );
    vault.write("notes/moved/in/one/after.md");
    vault.told_until("notes/moved/in/one/after.md");

    fs::remove_dir_all(vault.root.join("notes")).unwrap();
    vault.write("notes/again.md");
    vault.told_until("notes");
    vault.write("notes/again-later.md");
    vault.told_until("notes/again-later.md");
}

#[test]
fn a_folder_renamed_to_a_name_the_app_reads_is_watched_and_back_is_not() {
    let vault = listen(vault(&["build/pages"]));
    assert_eq!(vault.watched(), [""]);
    fs::rename(vault.root.join("build"), vault.root.join("pages")).unwrap();
    vault.told_until("pages");
    assert_eq!(vault.watched(), ["", "pages", "pages/pages"]);
    fs::rename(vault.root.join("pages"), vault.root.join("dist")).unwrap();
    vault.told_until("dist");
    assert_eq!(vault.watched(), [""]);
}

#[test]
fn a_cache_tag_ends_the_watch_below_its_folder_and_its_going_begins_it() {
    let vault = listen(vault(&["target/debug"]));
    fs::write(vault.root.join("target/CACHEDIR.TAG"), "").unwrap();
    vault.told_until("target/CACHEDIR.TAG");
    assert_eq!(vault.watched(), ["", "target"]);
    fs::remove_file(vault.root.join("target/CACHEDIR.TAG")).unwrap();
    vault.told_until("target/CACHEDIR.TAG");
    assert_eq!(vault.watched(), ["", "target", "target/debug"]);
}

#[test]
fn the_first_file_of_a_hidden_folder_the_app_reads_is_told() {
    let vault = listen(vault(&[]));
    for file in [".ontology-atlas/records/one.json", ".codex/config.toml"] {
        vault.write(file);
        vault.told_until(file);
    }
}

#[test]
fn a_vault_that_went_fails_the_watch_so_the_next_ask_starts_another() {
    let vault = listen(vault(&["notes"]));
    fs::remove_dir_all(&*vault.root).unwrap();
    let until = Instant::now() + LONGEST_WAIT;
    while vault
        .answers
        .recv_timeout(until.saturating_duration_since(Instant::now()))
        .expect("the watch says that it failed")
        .is_ok()
    {}
    let missing = run_watcher(&vault.root, |_| {});
    assert!(missing.is_err(), "nothing to watch");
}
