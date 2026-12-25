//! Each press is compared with what Git itself says of the repository before and after it.

use std::fs;
use tauri::async_runtime::block_on;

use serde_json::{Value, json};

use super::*;
use crate::git::PageIndexes;
use crate::git::repository_changes::repository_changes;
use crate::git::repository_files::test_support::{Planted, numbered};
use crate::git::test_support::presses::git_commit_chosen;
use crate::git::turn::git_commit_stop;

mod before;
mod filtered;
mod folders;
#[cfg(unix)]
mod hooks;
#[cfg(unix)]
mod locks;
#[cfg(unix)]
mod merge;
#[cfg(unix)]
mod others;
#[cfg(target_os = "macos")]
mod recorded;
#[cfg(unix)]
mod stopped;
mod unseen;

/// What a commit that was not made must leave alone.
#[derive(Debug, PartialEq, Eq)]
struct Records {
    heads: String,
    /// Mode, object and name of every entry, with its marks.
    index: String,
    locks: Vec<String>,
}

impl Planted {
    /// A repository of `files` in which a commit has a name on it.
    fn with_a_name(label: &str, files: &[(&str, &str)]) -> Self {
        let planted = Self::new(label, files);
        planted.set_a_name();
        planted
    }

    fn set_a_name(&self) {
        test_git_settings::set(
            &self.work,
            &[
                ("user.name", "Mina"),
                ("user.email", "mina@example.invalid"),
            ],
        );
    }

    /// The files `paths` as the page has them from its rows.
    #[track_caller]
    fn shown(&self, paths: &[&str]) -> Vec<FileChosen> {
        let answer =
            repository_changes(&self.vault(), &PageIndexes::default()).expect("the read goes well");
        let answer = serde_json::to_value(answer).unwrap();
        let rows = answer["rows"].as_array().unwrap();
        let row = |path: &&str| {
            let row = rows.iter().find(|row| row["path"] == *path);
            let row = row.unwrap_or_else(|| panic!("{path} has no row"));
            serde_json::from_value(row.clone()).unwrap()
        };
        paths.iter().map(row).collect()
    }

    fn press(&self, files: Vec<FileChosen>) -> Value {
        self.press_on(Some("main"), "Say what changed", files)
    }

    fn press_on(&self, branch: Option<&str>, subject: &str, files: Vec<FileChosen>) -> Value {
        press_in(self.vault(), branch, subject, files)
    }

    /// Commits `paths` as they are shown now.
    #[track_caller]
    fn commit(&self, paths: &[&str]) -> Value {
        self.press(self.shown(paths))
    }

    fn records(&self) -> Records {
        Records {
            heads: self.git(&["for-each-ref"]),
            index: self.git(&["ls-files", "--stage", "-v"]),
            locks: self.locks(),
        }
    }

    /// The locks and the files of Atlas in the Git folder.
    fn locks(&self) -> Vec<String> {
        let names = fs::read_dir(self.work.join(".git")).unwrap();
        let names = names.map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned());
        let left = |name: &String| name.contains("lock") || name.contains("atlas");
        names.filter(left).collect()
    }

    /// The status and the names of the last commit, a rename as a removal and a new file.
    fn last_commit(&self) -> Vec<String> {
        let show = [
            "-c",
            "core.quotePath=false",
            "show",
            "--format=",
            "--name-status",
            "--no-renames",
        ];
        self.git(&show)
            .lines()
            .map(|line| line.replace('\t', " "))
            .collect()
    }

    fn status(&self) -> Vec<String> {
        let status = [
            "-c",
            "core.quotePath=false",
            "status",
            "--porcelain",
            "--untracked-files=all",
        ];
        // Git's helper trims the first line, whose first column may be a space.
        let text = self.git(&[&status[..], &["--branch"]].concat());
        text.lines().skip(1).map(str::to_string).collect()
    }

    /// `press` makes no commit, answers `expected` and leaves everything as it was.
    #[expect(clippy::needless_pass_by_value, reason = "each caller makes one")]
    #[track_caller]
    fn refuses(&self, expected: Value, press: impl FnOnce() -> Value) {
        let before = self.records();
        assert_eq!(press(), expected);
        assert_eq!(self.records(), before);
    }
}

fn press_in(vault: String, branch: Option<&str>, subject: &str, files: Vec<FileChosen>) -> Value {
    let branch = branch.map(str::to_string);
    let answer = git_commit_chosen(vault, subject.to_string(), None, branch, files);
    serde_json::to_value(answer.expect("an answer")).unwrap()
}

/// The answer of a commit that holds exactly the `files` files that were chosen.
#[track_caller]
fn assert_only_what_was_chosen(planted: &Planted, answer: &Value, files: usize) {
    let expected = json!({
        "state": "committed",
        "hash": planted.git(&["rev-parse", "HEAD"]),
        "files": files,
        "alsoHeld": [],
        "stopped": false,
        "stillStaged": [],
    });
    assert_eq!(*answer, expected);
    assert_eq!(planted.locks(), [""; 0]);
}

#[test]
fn a_commit_holds_the_chosen_files_and_leaves_what_is_staged_beside_them() {
    let files = [
        "edited.txt",
        "left.txt",
        "-rf",
        "src/before.txt",
        "staged.txt",
        "partly.txt",
        "gone.txt",
    ];
    let long = numbered(20);
    let planted = Planted::with_a_name("commit-chosen", &files.map(|file| (file, long.as_str())));
    for file in ["edited.txt", "left.txt", "-rf", "staged.txt", "partly.txt"] {
        planted.write(file, "two\n");
    }
    planted.git(&["add", "staged.txt", "partly.txt"]);
    planted.write("partly.txt", "three\n");
    planted.git(&["mv", "src/before.txt", "src/after.txt"]);
    planted.write("src/after.txt", long + "one more\n");
    planted.write("src/새 문서.md", "새 글\n");
    planted.write("new.txt", "new\n");
    planted.remove("gone.txt");
    let staged = || planted.git(&["ls-files", "--stage", "staged.txt", "partly.txt"]);
    let before = staged();

    let answer = planted.commit(&["src/after.txt", "src/새 문서.md", "-rf", "gone.txt"]);

    assert_only_what_was_chosen(&planted, &answer, 4);
    assert_eq!(
        planted.last_commit(),
        [
            "M -rf",
            "D gone.txt",
            "A src/after.txt",
            "D src/before.txt",
            "A src/새 문서.md"
        ]
    );
    assert_eq!(staged(), before);
    assert_eq!(
        planted.status(),
        [
            " M edited.txt",
            " M left.txt",
            "MM partly.txt",
            "M  staged.txt",
            "?? new.txt"
        ]
    );
    let message = planted.git(&["log", "-1", "--format=%B|%an|%ae"]);
    assert_eq!(message, "Say what changed\n|Mina|mina@example.invalid");
}

#[test]
fn a_partly_staged_file_goes_in_as_it_stands_on_disk() {
    let planted = Planted::with_a_name("commit-partly", &[("a.txt", "one\n")]);
    planted.write("a.txt", "staged\n");
    planted.git(&["add", "a.txt"]);
    planted.write("a.txt", "on disk\n");
    let answer = planted.commit(&["a.txt"]);
    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(planted.git(&["show", "HEAD:a.txt"]), "on disk");
    assert_eq!(planted.status(), [""; 0]);
}

#[test]
fn the_first_commit_holds_the_chosen_files_alone() {
    let planted = Planted::unborn("commit-first");
    planted.set_a_name();
    for file in ["a.txt", "b.txt", "c.txt", "d/e.txt"] {
        planted.write(file, "one\n");
    }
    planted.git(&["add", "b.txt"]);
    let answer = planted.commit(&["a.txt", "d/e.txt"]);
    assert_only_what_was_chosen(&planted, &answer, 2);
    assert_eq!(planted.last_commit(), ["A a.txt", "A d/e.txt"]);
    assert_eq!(planted.status(), ["A  b.txt", "?? c.txt"]);
}

/// Their names are longer than a pipe holds and than a command line may be.
#[test]
fn more_files_than_a_command_line_names_go_in_together() {
    const COUNT: usize = 1_500;
    let planted = Planted::with_a_name("commit-many", &[("a.txt", "one\n")]);
    let name = |at: usize| format!("{}/{at}.txt", "a-long-folder-name".repeat(4));
    let names: Vec<String> = (0..COUNT).map(name).collect();
    for name in &names {
        planted.write(name, "one\n");
    }
    planted.write("a.txt", "two\n");
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let answer = planted.commit(&names);
    assert_only_what_was_chosen(&planted, &answer, COUNT);
    assert_eq!(planted.status(), [" M a.txt"]);
}

#[test]
fn the_message_is_the_subject_and_the_description() {
    let planted = Planted::with_a_name("commit-message", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    let answer = git_commit_chosen(
        planted.vault(),
        "  --amend 주문을 고침 ".to_string(),
        Some("Why.\n\n- one\n".to_string()),
        Some("main".to_string()),
        planted.shown(&["a.txt"]),
    );
    let answer = serde_json::to_value(answer.unwrap()).unwrap();
    assert_only_what_was_chosen(&planted, &answer, 1);
    let message = planted.git(&["log", "-1", "--format=%B"]);
    assert_eq!(message, "--amend 주문을 고침\n\nWhy.\n\n- one");
}

/// Git stores these otherwise than they stand on disk, with no other hand in it.
#[test]
fn what_git_itself_converts_is_not_named() {
    let files = [("crlf.txt", "one\r\n"), ("lf.txt", "one\n")];
    let planted = Planted::with_a_name("commit-line-ends", &files);
    planted.git(&["config", "core.autocrlf", "true"]);
    for file in ["crlf.txt", "lf.txt", "new.txt"] {
        planted.write(file, "one\r\ntwo\r\n");
    }
    let answer = planted.commit(&["crlf.txt", "lf.txt", "new.txt"]);
    assert_only_what_was_chosen(&planted, &answer, 3);
    assert_eq!(planted.status(), [""; 0]);
}

/// The filter that keeps large files elsewhere is the person's own, as `git lfs install` leaves it.
#[cfg(unix)]
#[test]
fn a_file_the_persons_own_filter_stores_is_not_named() {
    let planted = Planted::with_a_name(
        "commit-stored-elsewhere",
        &[(".gitattributes", "*.psd filter=elsewhere\n")],
    );
    let folder = crate::test_folder::TestFolder::new("commit-own-filter");
    let own = folder.join("config");
    let filter = "[filter \"elsewhere\"]\n\tclean = sed s/^/pointer:/\n\tsmudge = sed s/^pointer://\n\trequired = true\n";
    fs::write(&own, filter).unwrap();
    let path = std::env::var("PATH").unwrap();
    let git = format!(
        "GIT_CONFIG_GLOBAL='{}' PATH='{path}' exec git \"$@\"",
        own.display()
    );
    crate::test_program::write_stand_in(&folder.join("git"), &git);
    planted.write("cover.psd", "large\n");
    let chosen = planted.shown(&["cover.psd"]);

    let own_git = crate::test_git::stand_in::install(&folder, Duration::from_mins(1));
    let answer = planted.press(chosen);
    drop(own_git);

    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(planted.git(&["show", "HEAD:cover.psd"]), "pointer:large");
}

/// Git leaves a marked file alone when the commit names other files, and must go on doing so.
#[test]
fn a_file_git_was_told_not_to_look_at_keeps_its_mark_and_its_edit() {
    let files = [("docs/a.md", "one\n"), ("docs/b.md", "one\n")];
    let planted = Planted::with_a_name("commit-marked", &files);
    planted.git(&["update-index", "--assume-unchanged", "docs/b.md"]);
    planted.write("docs/a.md", "two\n");
    planted.write("docs/b.md", "kept out\n");
    let answer = planted.commit(&["docs/a.md"]);
    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(planted.last_commit(), ["M docs/a.md"]);
    let marks = planted.git(&["ls-files", "-v"]);
    assert_eq!(marks, "H docs/a.md\nh docs/b.md");
}

/// A squash that was settled by hand leaves conflicts with nothing to finish.
#[test]
fn a_settled_conflict_of_no_act_goes_in_and_an_open_one_stays() {
    let planted = Planted::unborn("commit-settled");
    planted.set_a_name();
    planted.write("open.txt", "one\n");
    planted.two_sides("settled.txt");
    planted.git(&["switch", "-q", "side"]);
    planted.write("open.txt", "theirs\n");
    planted.commit_all("theirs too");
    planted.git(&["switch", "-q", "main"]);
    planted.write("open.txt", "ours\n");
    planted.commit_all("ours too");
    planted.tries(&["merge", "--squash", "side"]);
    planted.write("settled.txt", "one\nboth\nthree\n");
    let open = planted.git(&["ls-files", "--stage", "open.txt"]);

    let answer = planted.commit(&["settled.txt"]);

    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(planted.last_commit(), ["M settled.txt"]);
    assert_eq!(planted.git(&["ls-files", "--stage", "open.txt"]), open);
    assert_eq!(planted.status(), ["UU open.txt"]);
}

#[test]
fn a_folder_outside_a_repository_has_no_answer() {
    let outside = crate::test_folder::TestFolder::plain("commit-outside");
    let vault = outside.to_string_lossy().into_owned();
    let answer = git_commit_chosen(vault.clone(), "x".to_string(), None, None, Vec::new());
    assert_eq!(answer, Ok(None));
    assert_eq!(block_on(git_commit_stop(vault)), Ok(false));
}
