//! Files that stand where a pull would write and that no commit holds: ignored ones, which Git's
//! own merge replaces without a word, and untracked ones.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{Value, json};

use crate::test_support::presses::git_pull;
use shown_changes::test_support::Scratch;

#[cfg(unix)]
mod as_git_merges;
mod as_plain_git;
#[cfg(unix)]
mod hidden_edits;

fn git_in(folder: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn write(folder: &Path, name: &str, text: &str) {
    let path = folder.join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// This computer's repository, which follows `origin/main`, and someone else's clone of it.
struct Pair {
    scratch: Scratch,
    other: PathBuf,
}

impl Pair {
    /// `files` are committed and on both computers.
    fn new(name: &str, files: &[(&str, &str)]) -> Self {
        let scratch = Scratch::made(name, &format!("{files:?}"), |scratch| {
            for (file, text) in files {
                write(&scratch.work, file, text);
            }
            scratch.git(&["add", "-A"]);
            scratch.git(&["commit", "-q", "--allow-empty", "-m", "shared"]);
            scratch.add_origin();
            scratch.git(&["push", "-q", "-u", "origin", "main"]);
            let origin = scratch.git(&["remote", "get-url", "origin"]);
            git_in(
                scratch.work.parent().unwrap(),
                // Before the first file is written, or Windows ends its lines another way.
                &[
                    "clone",
                    "-q",
                    "-c",
                    "core.autocrlf=false",
                    "--branch",
                    "main",
                    &origin,
                    "other",
                ],
            );
            let other = scratch.work.with_file_name("other");
            test_git_settings::set(&other, &test_git_settings::TESTER);
            test_git_settings::forget_addresses(&scratch.work);
            test_git_settings::forget_addresses(&other);
        });
        let other = scratch.work.with_file_name("other");
        scratch.follow_origin(&scratch.work);
        scratch.follow_origin(&other);
        Self { scratch, other }
    }

    /// The other computer changes its folder, commits all of it and pushes.
    fn arrives(&self, change: impl FnOnce(&Path)) {
        change(&self.other);
        git_in(&self.other, &["add", "-A", "-f"]);
        git_in(&self.other, &["commit", "-qm", "from another computer"]);
        git_in(&self.other, &["push", "-q", "origin", "HEAD:main"]);
    }

    fn here(&self) -> &Path {
        &self.scratch.work
    }

    fn ignore(&self, patterns: &str) {
        let exclude = self.here().join(".git").join("info").join("exclude");
        fs::create_dir_all(exclude.parent().unwrap()).unwrap();
        fs::write(exclude, patterns).unwrap();
    }

    /// A commit of this computer's own, so the pull is a real merge.
    fn diverge(&self) {
        let own = self.scratch.git(&["rev-list", "--count", "HEAD"]);
        self.scratch.commit(&format!("mine-{own}.md"), &own);
    }

    fn pull(&self) -> Result<Value, String> {
        git_pull(self.scratch.vault()).map(|answer| serde_json::to_value(answer).unwrap())
    }

    /// Presses Pull. It must pull nothing and name `names`.
    #[track_caller]
    fn stops_for(&self, names: &[&str]) {
        let before = self.state();
        assert_eq!(self.pull(), Ok(json!({ "ok": false, "inWay": names })));
        assert_eq!(before, self.state(), "a stopped pull changed something");
    }

    /// The same for files of the person's own changes, which Git itself refuses to merge over.
    #[track_caller]
    fn stops_for_changes(&self, names: &[&str]) {
        let before = self.state();
        assert_eq!(self.pull(), Ok(json!({ "ok": false, "changed": names })));
        assert_eq!(before, self.state(), "a stopped pull changed something");
    }

    #[track_caller]
    fn brings(&self, changed: usize) {
        let answer = self.pull().unwrap();
        assert_eq!(answer["ok"], true, "{answer}");
        assert_eq!(answer["changedFiles"], changed, "{answer}");
        assert_eq!(answer["upstream"], "origin/main", "{answer}");
    }

    /// As [`Scratch::with_git`].
    #[cfg(unix)]
    fn with_git(&self, first: &str) -> git_calls::test_git::stand_in::Guard {
        self.scratch.with_git(first)
    }

    /// Git before 2.38, which has no `merge-tree --write-tree`.
    #[cfg(unix)]
    fn with_old_git(&self) -> git_calls::test_git::stand_in::Guard {
        self.with_git("for argument in \"$@\"; do [ \"$argument\" = merge-tree ] && exit 129; done")
    }

    /// The commit, the index, and every file with its bytes.
    fn state(&self) -> (String, String, Vec<(PathBuf, Vec<u8>)>) {
        fn read(folder: &Path, files: &mut Vec<(PathBuf, Vec<u8>)>) {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                let kind = fs::symlink_metadata(&path).unwrap().file_type();
                if path.ends_with(".git") {
                } else if kind.is_symlink() {
                    let target = fs::read_link(&path).unwrap();
                    files.push((path, target.to_string_lossy().into_owned().into_bytes()));
                } else if kind.is_dir() {
                    files.push((path.clone(), Vec::new()));
                    read(&path, files);
                } else {
                    let bytes = fs::read(&path).unwrap();
                    files.push((path, bytes));
                }
            }
        }
        let mut files = Vec::new();
        read(self.here(), &mut files);
        files.sort();
        (
            self.scratch.git(&["rev-parse", "HEAD"]),
            self.scratch.git(&["ls-files", "-s"]),
            files,
        )
    }

    /// Whether this disk finds a file by another letter case.
    fn folds_case(&self) -> bool {
        self.here().join(".GIT").exists()
    }
}

#[test]
fn an_ignored_and_an_untracked_file_where_commits_add_theirs_stop_the_pull() {
    let pair = Pair::new("in-way-added", &[]);
    pair.ignore(".env\n");
    write(pair.here(), ".env", "TOKEN=mine\n");
    write(pair.here(), "new.md", "mine\n");
    pair.arrives(|other| {
        write(other, ".env", "TOKEN=theirs\n");
        write(other, "new.md", "theirs\n");
        write(other, "free.md", "theirs\n");
    });
    pair.stops_for(&[".env", "new.md"]);

    // Both moved away, the same press brings all three.
    for name in [".env", "new.md"] {
        fs::rename(
            pair.here().join(name),
            pair.here().join(".git").join(name.trim_start_matches('.')),
        )
        .unwrap();
    }
    pair.brings(3);
    assert_eq!(
        fs::read_to_string(pair.here().join(".env")).unwrap(),
        "TOKEN=theirs\n"
    );
}

#[test]
fn a_merge_of_both_sides_stops_for_the_same_files_and_then_merges() {
    let pair = Pair::new("in-way-merge", &[]);
    pair.ignore("*.local\n");
    write(pair.here(), "keys.local", "mine\n");
    pair.arrives(|other| write(other, "keys.local", "theirs\n"));
    pair.diverge();
    pair.stops_for(&["keys.local"]);

    fs::remove_file(pair.here().join("keys.local")).unwrap();
    pair.brings(1);
}

/// `--no-renames`: a rename lands on a name that is new here.
#[test]
fn a_file_an_incoming_rename_lands_on_stops_the_pull() {
    let pair = Pair::new("in-way-rename", &[("plan.md", "one\ntwo\nthree\n")]);
    pair.ignore("moved.md\n");
    write(pair.here(), "moved.md", "mine\n");
    pair.arrives(|other| fs::rename(other.join("plan.md"), other.join("moved.md")).unwrap());
    pair.stops_for(&["moved.md"]);
}

/// This side renamed the folder, so the merge puts the other side's new file in the new place.
#[test]
fn a_file_the_merge_moves_into_a_renamed_folder_stops_the_pull() {
    let files = [("old/a.md", "a\na\na\n"), ("old/b.md", "b\nb\nb\n")];
    let pair = Pair::new("in-way-folder-rename", &files);
    pair.scratch.git(&["mv", "old", "new"]);
    pair.scratch.git(&["commit", "-qm", "rename the folder"]);
    pair.ignore("c.md\n");
    write(pair.here(), "new/c.md", "mine\n");
    pair.arrives(|other| write(other, "old/c.md", "theirs\n"));
    pair.stops_for(&["new/c.md"]);
}

/// The removal of the file is already committed here, and the other side changed it: the merge
/// would leave the other side's text at that name.
#[test]
fn a_kept_file_whose_removal_is_committed_here_stops_the_pull() {
    let pair = Pair::new("in-way-untracked-here", &[(".env", "TOKEN=\n")]);
    pair.scratch.git(&["rm", "-q", "--cached", ".env"]);
    pair.scratch.git(&["commit", "-qm", "untrack"]);
    pair.ignore(".env\n");
    write(pair.here(), ".env", "TOKEN=mine\n");
    pair.arrives(|other| write(other, "other.md", "other\n"));
    pair.brings(1);
    assert_eq!(
        fs::read_to_string(pair.here().join(".env")).unwrap(),
        "TOKEN=mine\n",
        "their unchanged copy does not come back"
    );

    pair.arrives(|other| write(other, ".env", "TOKEN=theirs\n"));
    pair.stops_for(&[".env"]);
}

#[test]
fn a_folder_where_a_file_would_come_stops_the_pull() {
    let pair = Pair::new("in-way-folder", &[("docs/kept.md", "kept\n")]);
    pair.ignore("build\nlocal\ncache\n");
    write(pair.here(), "build/deep/out.js", "mine\n");
    write(pair.here(), "docs/local/key", "mine\n");
    fs::create_dir_all(pair.here().join("cache").join("empty")).unwrap();
    pair.arrives(|other| {
        write(other, "build", "theirs\n");
        write(other, "cache", "theirs\n");
        fs::remove_dir_all(other.join("docs")).unwrap();
        write(other, "docs", "theirs\n");
    });
    // The whole folder is named where Git holds nothing in it, and only the file elsewhere. An
    // empty folder holds nothing to lose.
    pair.stops_for(&["build/", "docs/local/"]);

    fs::remove_dir_all(pair.here().join("build")).unwrap();
    fs::remove_dir_all(pair.here().join("docs").join("local")).unwrap();
    pair.brings(4);
}

#[test]
fn a_file_where_a_folder_would_come_stops_the_pull_once() {
    let pair = Pair::new("in-way-parent", &[("notes", "tracked\n")]);
    pair.ignore("cache\n");
    write(pair.here(), "cache", "mine\n");
    pair.arrives(|other| {
        write(other, "cache/deep/one", "theirs\n");
        write(other, "cache/two", "theirs\n");
        // Git holds this one, so it is replaced as in any merge.
        fs::remove_file(other.join("notes")).unwrap();
        write(other, "notes/three", "theirs\n");
    });
    pair.stops_for(&["cache"]);

    fs::remove_file(pair.here().join("cache")).unwrap();
    pair.brings(4);
}

/// Git takes the link itself away; what it points at is another folder's, and is not looked at.
#[cfg(unix)]
#[test]
fn a_link_where_or_above_where_a_file_would_come_stops_the_pull() {
    use std::os::unix::fs::symlink;
    let pair = Pair::new("in-way-link", &[]);
    pair.ignore("above\nat\ndangling\n");
    let away = pair.here().with_file_name("away");
    write(&away, "x", "away\n");
    symlink("../away", pair.here().join("above")).unwrap();
    symlink("../away/x", pair.here().join("at")).unwrap();
    symlink("nowhere", pair.here().join("dangling")).unwrap();
    pair.arrives(|other| {
        for name in ["above/x", "at", "dangling"] {
            write(other, name, "theirs\n");
        }
    });
    pair.stops_for(&["above", "at", "dangling"]);
    assert_eq!(fs::read_to_string(away.join("x")).unwrap(), "away\n");
}

#[test]
fn unusual_names_are_found_and_named_as_they_are() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let mut names = vec!["it's 100% \u{ac00}.md", "a -> b", "-rf"];
    if cfg!(unix) {
        names.extend(["tab\there", "line\nbreak", "\"quoted\"", ":(top)x"]);
    }
    if cfg!(windows) {
        names.retain(|name| !name.contains('>'));
    }
    names.sort_unstable();
    let pair = Pair::new("in-way-names", &[]);
    for name in &names {
        write(pair.here(), name, "mine\n");
    }
    pair.arrives(|other| {
        for name in &names {
            write(other, name, "theirs\n");
        }
    });
    pair.stops_for(&names);
}

/// Where the disk tells no upper case from lower, `notes.md` would land on the ignored `NOTES.md`,
/// which is named as the person sees it. A tracked file whose case the other side changed is Git's.
#[test]
fn letter_case_hides_no_file_and_blames_no_tracked_one() {
    let pair = Pair::new("in-way-case", &[("Plan.md", "plan\n"), ("Src/a.md", "a\n")]);
    pair.ignore("NOTES.md\n");
    write(pair.here(), "NOTES.md", "mine\n");
    pair.arrives(|other| {
        for (from, to) in [("Plan.md", "plan.md"), ("Src/a.md", "Src/A.md")] {
            git_in(other, &["mv", from, to]);
        }
        write(other, "notes.md", "theirs\n");
    });
    if pair.folds_case() {
        pair.stops_for(&["NOTES.md"]);
        fs::remove_file(pair.here().join("NOTES.md")).unwrap();
    }
    pair.brings(3);
    assert_eq!(
        fs::read_to_string(pair.here().join("plan.md")).unwrap(),
        "plan\n"
    );
}

/// Finder writes a name with its accents and syllables apart, and Git on a Mac keeps it composed.
/// Both are one file, so the folder's tracked file is held and only the ignored one is named.
#[cfg(target_os = "macos")]
#[test]
fn a_name_the_disk_keeps_decomposed_is_the_file_git_holds() {
    let decomposed = "\u{1106}\u{1166}\u{1106}\u{1169}";
    let tracked = format!("{decomposed}/{decomposed}.md");
    let pair = Pair::new("in-way-decomposed", &[(&tracked, "tracked\n")]);
    pair.ignore("*.log\n");
    let secret = format!("{decomposed}/a.log");
    pair.arrives(|other| {
        fs::remove_dir_all(other.join(decomposed)).unwrap();
        write(other, "\u{ba54}\u{baa8}", "theirs\n");
    });
    // The checkout wrote the composed name; the person's own file is spelled by Finder.
    fs::remove_dir_all(pair.here().join(decomposed)).unwrap();
    write(pair.here(), &tracked, "tracked\n");
    write(pair.here(), &secret, "mine\n");
    pair.stops_for(&[&secret]);
    fs::remove_file(pair.here().join(&secret)).unwrap();
    pair.brings(2);
}

/// Looking at what a merge would write merges in earnest, and a merge can start a program that
/// `.git/config` names.
#[cfg(unix)]
#[test]
fn looking_at_the_merge_starts_no_program_the_repository_names() {
    let pair = Pair::new("in-way-driver", &[("both.md", "one\ntwo\nthree\n")]);
    let ran = pair.here().with_file_name("driver-ran");
    let driver = format!("echo ran >> '{}'; exit 0", ran.display());
    pair.scratch
        .git(&["config", "merge.planted.driver", &driver]);
    pair.scratch
        .commit(".gitattributes", "both.md merge=planted\n");
    pair.scratch.commit("both.md", "ONE\ntwo\nthree\n");
    pair.ignore(".env\n");
    write(pair.here(), ".env", "TOKEN=mine\n");
    pair.arrives(|other| {
        write(other, "both.md", "one\ntwo\nTHREE\n");
        write(other, ".env", "TOKEN=theirs\n");
    });
    pair.stops_for(&[".env"]);
    assert!(!ran.exists(), "the repository's merge driver ran");
}

/// A repository inside this one: its folder is left alone when the other side records it, a file
/// in its place is not, and neither is its folder when the other side makes it a file.
#[test]
fn a_repository_inside_stops_the_pull_only_where_its_files_would_go() {
    let commit = |folder: &Path| {
        fs::create_dir(folder).unwrap();
        test_git_settings::repository(folder, &[]);
        write(folder, "s.md", "s\n");
        git_in(folder, &["add", "-A"]);
        let who = [
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ];
        let mut args = who.to_vec();
        args.extend(["commit", "-qm", "inner"]);
        git_in(folder, &args);
    };
    let pair = Pair::new("in-way-repository", &[]);
    commit(&pair.other.join("kept"));
    commit(&pair.other.join("file"));
    commit(&pair.here().join("kept"));
    write(pair.here(), "file", "mine\n");
    pair.arrives(|_| {});
    pair.stops_for(&["file"]);
    fs::remove_file(pair.here().join("file")).unwrap();
    pair.brings(2);

    write(pair.here(), "kept/unsaved.md", "mine\n");
    pair.arrives(|other| {
        fs::remove_dir_all(other.join("kept")).unwrap();
        write(other, "kept", "theirs\n");
    });
    pair.stops_for(&["kept/"]);
}

/// Git before 2.38 cannot say what a merge would give, so the names the other side brought are
/// looked for instead.
#[cfg(unix)]
#[test]
fn a_git_that_cannot_merge_into_a_tree_still_stops_the_pull() {
    let pair = Pair::new(
        "in-way-old-git",
        &[(".env", "TOKEN=\n"), ("here.md", "x\n")],
    );
    pair.scratch
        .git(&["rm", "-q", "--cached", ".env", "here.md"]);
    pair.scratch.git(&["commit", "-qm", "untrack"]);
    pair.ignore("*\n");
    write(pair.here(), ".env", "TOKEN=mine\n");
    write(pair.here(), "new.md", "mine\n");
    pair.arrives(|other| {
        write(other, ".env", "TOKEN=theirs\n");
        write(other, "new.md", "theirs\n");
    });
    let _old = pair.with_old_git();
    pair.stops_for(&[".env", "new.md"]);
}

/// What stands in the person's own files is named, and what Git would merge beside is not.
#[test]
fn changed_files_that_stop_the_pull_are_named_and_no_other() {
    let files = [
        ("a b.md", "one\n"),
        ("gone.md", "one\n"),
        ("메모.md", "one\n"),
        ("quiet.md", "one\n"),
        ("same.md", "one\n"),
    ];
    let pair = Pair::new("in-way-changed", &files);
    pair.arrives(|other| {
        for name in ["a b.md", "gone.md", "메모.md", "same.md"] {
            write(other, name, "theirs\n");
        }
    });
    for name in ["a b.md", "메모.md", "quiet.md"] {
        write(pair.here(), name, "unsaved\n");
    }
    fs::remove_file(pair.here().join("gone.md")).unwrap();
    write(pair.here(), "same.md", "theirs\n");
    pair.scratch.git(&["add", "same.md"]);
    // A branch that only moves on merges over a file that is already what comes.
    pair.stops_for_changes(&["a b.md", "gone.md", "메모.md"]);

    // A merge of two sides takes no staged change, wherever it is.
    write(pair.here(), "quiet.md", "one\n");
    pair.scratch.git(&["checkout", "-q", "--", "gone.md"]);
    pair.scratch.git(&["reset", "-q", "same.md"]);
    write(pair.here(), "same.md", "one\n");
    pair.diverge();
    write(pair.here(), "quiet.md", "staged\n");
    pair.scratch.git(&["add", "quiet.md"]);
    pair.stops_for_changes(&["a b.md", "quiet.md", "메모.md"]);
    pair.scratch.git(&["reset", "-q", "quiet.md"]);
    pair.stops_for_changes(&["a b.md", "메모.md"]);
}

/// Git itself would write it again without a word, and the deletion would be lost.
#[test]
fn a_deleted_file_alone_stops_the_pull_that_would_write_it_again() {
    for diverges in [false, true] {
        let files = [("gone.md", "one\n"), ("both.md", "one\n")];
        let pair = Pair::new("in-way-deleted", &files);
        pair.arrives(|other| {
            write(other, "gone.md", "theirs\n");
            fs::remove_file(other.join("both.md")).unwrap();
        });
        if diverges {
            pair.diverge();
        }
        for name in ["gone.md", "both.md"] {
            fs::remove_file(pair.here().join(name)).unwrap();
        }
        pair.stops_for_changes(&["gone.md"]);
        pair.scratch.git(&["checkout", "-q", "--", "gone.md"]);
        assert_eq!(pair.pull().unwrap()["ok"], true);
        assert!(!pair.here().join("both.md").exists());
    }
}

/// The merge beside a replaced filter is another command, and Git refuses it alike.
#[test]
fn a_pull_beside_a_replaced_filter_names_the_changed_files_too() {
    let pair = Pair::new("in-way-filter-changed", &[("note.md", "one\n")]);
    pair.scratch
        .git(&["config", "filter.planted.clean", "echo planted"]);
    pair.arrives(|other| write(other, "note.md", "theirs\n"));
    write(pair.here(), "note.md", "unsaved\n");
    pair.stops_for_changes(&["note.md"]);
}

/// Where the repository's own config names a filter, the merge is another command.
#[test]
fn a_pull_beside_a_replaced_filter_stops_for_the_same_files() {
    let pair = Pair::new("in-way-filter", &[]);
    pair.scratch
        .git(&["config", "filter.planted.clean", "echo planted"]);
    pair.ignore(".env\n");
    write(pair.here(), ".env", "TOKEN=mine\n");
    pair.arrives(|other| write(other, ".env", "TOKEN=theirs\n"));
    pair.stops_for(&[".env"]);
    pair.diverge();
    pair.stops_for(&[".env"]);
}

/// Before the first commit Git itself refuses an untracked file and an ignored one alike.
#[test]
fn a_pull_into_a_branch_without_commits_keeps_gits_own_answer() {
    let pair = Pair::new("in-way-unborn", &[(".env", "TOKEN=theirs\n")]);
    let work = pair.here();
    fs::remove_file(work.join(".git").join("refs").join("heads").join("main")).unwrap();
    pair.scratch.git(&["rm", "-rfq", "--cached", "."]);
    for name in [".env", "one.md"] {
        fs::remove_file(work.join(name)).unwrap();
    }
    pair.ignore(".env\n");
    write(work, ".env", "TOKEN=mine\n");

    let refusal = pair.pull().unwrap_err();
    assert_eq!(refusal, "local-changes", "Git's line ends before its names");
    assert_eq!(
        fs::read_to_string(work.join(".env")).unwrap(),
        "TOKEN=mine\n"
    );

    fs::remove_file(work.join(".env")).unwrap();
    let answer = pair.pull().unwrap();
    assert_eq!(answer["ok"], true, "{answer}");
    assert_eq!(answer["changedFiles"], Value::Null, "{answer}");
    let incoming = git_history::commands::git_incoming(pair.scratch.vault()).unwrap();
    let incoming = serde_json::to_value(incoming).unwrap();
    assert!(incoming["lastCheck"].is_number(), "{incoming}");
}

/// What a pull says and records where nothing is in the way, compared with `git pull` itself.
#[test]
fn a_pull_with_nothing_in_the_way_does_what_git_pull_does() {
    let pair = Pair::new("in-way-none", &[]);
    pair.arrives(|other| write(other, "theirs.md", "theirs\n"));
    pair.diverge();
    let twin = pair.here().with_file_name("twin");
    let parent = pair.here().parent().unwrap();
    git_in(
        parent,
        &["clone", "-q", &pair.here().to_string_lossy(), "twin"],
    );
    let origin = pair.scratch.git(&["remote", "get-url", "origin"]);
    git_in(&twin, &["config", "remote.origin.url", &origin]);
    test_git_settings::set(&twin, &test_git_settings::TESTER);
    git_in(&twin, &["pull", "-q", "--no-rebase"]);

    pair.brings(1);

    let made = |folder: &Path| git_in(folder, &["log", "-1", "--format=%B%n%P%n%T"]);
    assert_eq!(made(pair.here()), made(&twin));

    // `git pull --no-rebase` reads these two itself. The merge must not lose them.
    pair.arrives(|other| write(other, "more.md", "more\n"));
    pair.diverge();
    pair.scratch.git(&["config", "merge.ff", "only"]);
    let refusal = pair.pull().unwrap_err();
    assert!(refusal.starts_with("pull-diverged"), "{refusal}");
    pair.scratch.git(&["config", "pull.ff", "only"]);
    pair.brings(1);
    pair.scratch.git(&["push", "-q", "origin", "main"]);
    git_in(&pair.other, &["pull", "-q"]);
    pair.arrives(|other| write(other, "forward.md", "forward\n"));
    pair.scratch.git(&["config", "pull.ff", "false"]);
    pair.brings(1);
    let parents = pair.scratch.git(&["log", "-1", "--format=%P"]);
    assert_eq!(parents.split_whitespace().count(), 2, "{parents}");
}

#[test]
fn a_pull_of_a_branch_the_remote_no_longer_has_says_so() {
    let pair = Pair::new("in-way-gone", &[]);
    git_in(&pair.other, &["push", "-q", "origin", "HEAD:other"]);
    git_in(
        &pair.here().with_file_name("origin.git"),
        &["symbolic-ref", "HEAD", "refs/heads/other"],
    );
    git_in(&pair.other, &["push", "-q", "origin", ":main"]);
    let refusal = pair.pull().unwrap_err();
    assert_eq!(
        refusal,
        "git-command-failed: git pull: Your configuration specifies to merge with the ref \
         'refs/heads/main'"
    );
}

#[test]
fn a_pull_of_an_unrelated_history_keeps_gits_own_answer() {
    let pair = Pair::new("in-way-unrelated", &[]);
    write(pair.here(), "theirs.md", "mine\n");
    pair.arrives(|other| write(other, "theirs.md", "theirs\n"));
    pair.scratch.git(&["checkout", "-q", "--orphan", "fresh"]);
    pair.scratch.git(&["commit", "-qm", "fresh"]);
    pair.scratch.git(&["branch", "-M", "fresh", "main"]);
    pair.scratch
        .git(&["branch", "-q", "--set-upstream-to", "origin/main"]);
    let refusal = pair.pull().unwrap_err();
    assert_eq!(
        refusal,
        "git-command-failed: git pull: fatal: refusing to merge unrelated histories"
    );
}
