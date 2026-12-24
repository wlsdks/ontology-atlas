//! What is refused before Git starts: nothing is committed, and no hook runs.

use std::path::Path;

use super::*;
use crate::git::repository_files::test_support::{APART, WHOLE};

impl Planted {
    pub(super) fn put_time(&self, path: &str, time: std::time::SystemTime) {
        let file = fs::OpenOptions::new()
            .write(true)
            .open(self.work.join(path));
        file.unwrap().set_modified(time).unwrap();
    }

    fn time_of(&self, path: &str) -> std::time::SystemTime {
        fs::metadata(self.work.join(path))
            .unwrap()
            .modified()
            .unwrap()
    }
}

fn changed(paths: &[&str]) -> Value {
    json!({ "state": "changed", "paths": paths })
}

fn not_allowed(path: &str, why: &str) -> Value {
    json!({ "state": "notAllowed", "files": [{ "path": path, "why": why }] })
}

#[test]
fn a_file_written_after_it_was_shown_is_named_and_not_committed() {
    let files = [("a.txt", "one\n"), ("b.txt", "one\n"), ("c.txt", "one\n")];
    let planted = Planted::with_a_name("commit-written-since", &files);
    for (file, _) in files {
        planted.write(file, "two\n");
    }
    planted.write("new.txt", "two\n");
    let shown = planted.shown(&["a.txt", "b.txt", "c.txt", "new.txt"]);
    planted.write("a.txt", "longer than before\n");
    let time = planted.time_of("b.txt");
    planted.write("b.txt", "six\n");
    planted.put_time("b.txt", time);
    planted.refuses(changed(&["a.txt", "b.txt"]), || planted.press(shown));
}

#[test]
fn a_file_no_longer_there_as_shown_is_named() {
    let planted = Planted::with_a_name("commit-gone-since", &[("a.txt", "one\n"), ("b", "1\n")]);
    planted.write("a.txt", "two\n");
    planted.write("b", "2\n");
    planted.write("new.txt", "new\n");
    let shown = planted.shown(&["a.txt", "b", "new.txt"]);
    // One is again as the last commit has it, one is deleted and one was never listed.
    planted.write("a.txt", "one\n");
    planted.remove("new.txt");
    let mut asked = shown.clone();
    asked.push(FileChosen {
        path: "../elsewhere.txt".to_string(),
        old_path: None,
        stamp: String::new(),
    });
    let named = changed(&["../elsewhere.txt", "a.txt", "new.txt"]);
    planted.refuses(named, || planted.press(asked));
    planted.remove("b");
    let only_b = shown
        .into_iter()
        .filter(|file| file.path == "b")
        .collect::<Vec<_>>();
    planted.refuses(changed(&["b"]), || planted.press(only_b));
}

/// A terminal committed the same file meanwhile, so the lines shown are of another change.
#[test]
fn a_file_whose_last_commit_is_another_is_named() {
    let planted = Planted::with_a_name("commit-moved-under", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    let shown = planted.shown(&["a.txt"]);
    planted.commit_all("two");
    planted.git(&["commit", "-q", "--allow-empty", "-m", "more"]);
    planted.write("a.txt", "three\n");
    planted.commit_all("three");
    planted.write("a.txt", "two\n");
    planted.refuses(changed(&["a.txt"]), || planted.press(shown));
}

#[cfg(unix)]
#[test]
fn a_file_whose_mode_alone_changed_since_is_named() {
    use std::os::unix::fs::PermissionsExt;
    let planted = Planted::with_a_name("commit-mode", &[("run.sh", "one\n")]);
    planted.write("run.sh", "two\n");
    planted.write("new.sh", "two\n");
    let shown = planted.shown(&["run.sh", "new.sh"]);
    for file in ["run.sh", "new.sh"] {
        let runnable = fs::Permissions::from_mode(0o755);
        fs::set_permissions(planted.work.join(file), runnable).unwrap();
    }
    planted.refuses(changed(&["new.sh", "run.sh"]), || planted.press(shown));
}

fn with_a_submodule(label: &str) -> (Planted, std::path::PathBuf) {
    let planted = Planted::unborn(label);
    planted.set_a_name();
    let shared = planted.nested("shared");
    planted.write(
        ".gitmodules",
        "[submodule \"shared\"]\n\tpath = shared\n\turl = ./shared\n",
    );
    planted.commit_all("first");
    let step = |text: &str| {
        fs::write(shared.join("inner.txt"), text).unwrap();
        planted.commit_in(&shared);
    };
    step("two\n");
    (planted, shared)
}

#[test]
fn a_submodule_goes_in_by_the_commit_shown_and_by_no_other() {
    let (planted, shared) = with_a_submodule("commit-submodule");
    let shown = planted.shown(&["shared"]);
    fs::write(shared.join("inner.txt"), "three\n").unwrap();
    planted.commit_in(&shared);
    planted.refuses(changed(&["shared"]), || planted.press(shown));

    let answer = planted.commit(&["shared"]);
    assert_only_what_was_chosen(&planted, &answer, 1);
    let recorded = planted.git(&["rev-parse", "HEAD:shared"]);
    assert_eq!(recorded, planted.git_in(&shared, &["rev-parse", "HEAD"]));
}

/// Git would take no name for every changed file.
#[test]
fn a_press_with_no_file_commits_nothing() {
    let planted = Planted::with_a_name("commit-no-file", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.git(&["add", "a.txt"]);
    planted.refuses(changed(&[]), || planted.press(Vec::new()));
}

#[test]
fn a_commit_goes_to_the_branch_that_was_shown_or_nowhere() {
    let planted = Planted::with_a_name("commit-branch", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    let shown = planted.shown(&["a.txt"]);
    let moved = json!({ "state": "branchMoved" });
    planted.git(&["switch", "-qc", "other"]);
    planted.refuses(moved.clone(), || planted.press(shown.clone()));
    planted.git(&["switch", "-q", "--detach"]);
    planted.refuses(moved.clone(), || planted.press(shown.clone()));
    planted.refuses(moved, || planted.press_on(None, "x", shown.clone()));
    planted.git(&["switch", "-q", "other"]);

    let answer = planted.press_on(Some("other"), "x", shown);
    assert_only_what_was_chosen(&planted, &answer, 1);
}

#[test]
fn a_blank_subject_starts_nothing() {
    let planted = Planted::with_a_name("commit-no-subject", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "new\n");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    #[cfg(unix)]
    planted.hook("pre-commit", "touch .git/hook-ran");
    for subject in ["", " \t\u{3000}\n"] {
        planted.refuses(json!({ "state": "noSubject" }), || {
            planted.press_on(Some("main"), subject, shown.clone())
        });
    }
    assert!(!planted.work.join(".git/hook-ran").exists());
}

/// `git rm --cached`: the commit would read the text from the disk again, ignored or not.
#[test]
fn a_file_taken_out_of_git_and_kept_is_refused() {
    // macOS may spell a name letter by letter, as here.
    let named = "\u{1106}\u{116e}\u{11ab}/a \u{1109}\u{1165}.md";
    let files = [
        (".env", "TOKEN=\n"),
        ("ignored.txt", "one\n"),
        (named, "one\n"),
    ];
    let planted = Planted::with_a_name("commit-kept", &files);
    let inner = planted.nested("inner");
    planted.commit_all("another repository");
    planted.write("ignored.txt", "two\n");
    planted.write(".git/info/exclude", "ignored.txt\n");
    planted.git(&["rm", "-rq", "--cached", "."]);
    planted.write(".env", "TOKEN=now-secret\n");
    let rows = Listing::read(&planted.work).unwrap().files;
    let paths: Vec<&str> = rows.iter().map(|row| row.path.as_str()).collect();
    assert_eq!(paths.len(), 4, "{paths:?}");
    for path in paths {
        let shown = planted.shown(&[path]);
        planted.refuses(not_allowed(path, "removedKept"), || planted.press(shown));
    }
    assert!(inner.join(".git").exists());
}

/// Gone from the disk as well, it is a removal like any other.
#[test]
fn a_file_taken_out_of_git_and_deleted_goes_in() {
    let planted = Planted::with_a_name("commit-gone", &[("a.txt", "one\n"), ("b.txt", "one\n")]);
    planted.git(&["rm", "-q", "--cached", "a.txt"]);
    planted.remove("a.txt");
    assert_only_what_was_chosen(&planted, &planted.commit(&["a.txt"]), 1);
    assert_eq!(planted.last_commit(), ["D a.txt"]);
}

/// `--only` reads a rename's old name from the disk too, where another text stands by now.
#[test]
fn a_rename_whose_old_name_holds_a_file_again_is_refused() {
    let text = numbered(10);
    let planted = Planted::with_a_name("commit-old-name", &[(".env", text.as_str())]);
    planted.git(&["mv", ".env", "example.txt"]);
    planted.write(".env", "TOKEN=now-secret\n");
    let shown = planted.shown(&["example.txt"]);
    assert_eq!(shown[0].old_path.as_deref(), Some(".env"));
    planted.refuses(not_allowed("example.txt", "letterCase"), || {
        planted.press(shown)
    });
}

#[test]
fn the_files_git_cannot_take_one_by_one_are_refused() {
    let planted = Planted::with_a_name(
        "commit-no-tick",
        &[
            ("kept/ends.txt", "one\ntwo\n"),
            ("away/other.txt", "one\n"),
            (".gitattributes", "* text=auto\n"),
        ],
    );
    planted.git(&["sparse-checkout", "set", "kept"]);
    planted.write("kept/ends.txt", "one\r\ntwo\r\n");
    planted.write("away/new.txt", "new\n");
    planted.nested("kept/worktree");
    for (path, why) in [
        ("kept/ends.txt", "lineEnds"),
        ("away/new.txt", "sparse"),
        ("kept/worktree", "ownRepository"),
    ] {
        let shown = planted.shown(&[path]);
        planted.refuses(not_allowed(path, why), || planted.press(shown));
    }
}

#[test]
fn a_rename_of_letter_case_alone_is_refused() {
    let planted = Planted::with_a_name("commit-letter-case", &[("Note.md", "one\n")]);
    if !planted.work.join("note.md").exists() {
        return; // This disk tells the two names apart.
    }
    planted.git(&["mv", "Note.md", "note.md"]);
    let shown = planted.shown(&["note.md"]);
    planted.refuses(not_allowed("note.md", "letterCase"), || {
        planted.press(shown)
    });
}

fn mark_of_a_filter(planted: &Planted) -> std::path::PathBuf {
    let ran = planted.work.join(".git").join("filter-ran");
    let mark = ran.to_string_lossy().replace('\\', "/");
    let clean = format!("touch '{mark}'; tr a-z b-za");
    planted.git(&["config", "filter.shift.clean", &clean]);
    planted.git(&["config", "filter.shift.required", "true"]);
    planted.commit_all("through the filter");
    // Git compares the content of a file as new as its index.
    let earlier = std::time::SystemTime::now() - Duration::from_mins(1);
    for file in [".gitattributes", "plan.secret", "open.txt"] {
        planted.put_time(file, earlier);
    }
    planted.git(&["update-index", "-q", "--refresh"]);
    ran
}

/// Only the repository's own config names the filter, which Atlas does not start.
#[test]
fn a_file_the_repository_filters_is_refused_and_every_other_goes_in_beside_it() {
    let files = [
        (".gitattributes", "*.secret filter=shift\n"),
        ("open.txt", "one\n"),
    ];
    let planted = Planted::with_a_name("commit-filter", &files);
    planted.write("plan.secret", "the plan\n");
    let ran = mark_of_a_filter(&planted);
    planted.write("plan.secret", "another plan\n");
    planted.write("open.txt", "two\n");
    planted.write("new.txt", "new\n");
    let _ = fs::remove_file(&ran);

    let shown = planted.shown(&["plan.secret", "open.txt"]);
    planted.refuses(not_allowed("plan.secret", "filter"), || {
        planted.press(shown)
    });
    let answer = planted.commit(&["open.txt", "new.txt"]);

    assert!(!Path::new(&ran).exists(), "the repository's program ran");
    assert_only_what_was_chosen(&planted, &answer, 2);
    assert_eq!(planted.last_commit(), ["A new.txt", "M open.txt"]);
}

#[test]
fn a_commit_waits_while_git_is_stopped_in_the_middle_of_something() {
    let operation = |name: &str| json!({ "state": "operation", "operation": name });
    let acts: [(&str, &[&str]); 5] = [
        ("merge", &["merge", "side"]),
        ("rebase", &["rebase", "side"]),
        ("cherry-pick", &["cherry-pick", "side"]),
        ("revert", &["revert", "--no-edit", "main~1"]),
        ("bisect", &["bisect", "start"]),
    ];
    for (name, act) in acts {
        let planted = Planted::unborn(&format!("commit-during-{name}"));
        planted.set_a_name();
        planted.two_sides("shared.txt");
        planted.tries(act);
        planted.write("other.txt", "new\n");
        let shown = planted.shown(&["other.txt"]);
        planted.refuses(operation(name), || planted.press(shown));
    }
    let planted = Planted::unborn("commit-during-patches");
    planted.set_a_name();
    planted.two_sides("shared.txt");
    let mail = planted.git(&["format-patch", "-1", "--stdout", "side"]);
    planted.write(".git/side.patch", mail + "\n");
    planted.tries(&["am", "--3way", ".git/side.patch"]);
    planted.write("other.txt", "new\n");
    let shown = planted.shown(&["other.txt"]);
    planted.refuses(operation("patches"), || planted.press(shown));
}

/// A range of picks whose conflict was settled by a plain commit leaves only its to-do list.
#[test]
fn a_commit_waits_while_a_list_of_commits_is_left() {
    let planted = Planted::unborn("commit-left-list");
    planted.set_a_name();
    planted.two_sides("shared.txt");
    planted.git(&["switch", "-q", "side"]);
    planted.write("later.txt", "later\n");
    planted.commit_all("later");
    planted.git(&["switch", "-q", "main"]);
    planted.tries(&["cherry-pick", "side~2..side"]);
    planted.write("shared.txt", "settled\n");
    planted.git(&["add", "shared.txt"]);
    planted.git(&["commit", "-qm", "settled"]);
    planted.write("other.txt", "new\n");
    let shown = planted.shown(&["other.txt"]);
    let left = json!({ "state": "operation", "operation": "cherry-pick" });
    planted.refuses(left, || planted.press(shown));
}

/// The page still shows the row of a new file, and a commit of it would hold one file twice.
#[test]
fn the_row_of_a_new_file_that_git_holds_under_another_name_is_not_committed() {
    for (known, on_disk) in [(APART, WHOLE), ("Note.txt", "note.txt")] {
        let planted = Planted::respelled("commit-spelled", known, on_disk, "one\n");
        planted.set_a_name();
        if !planted.finds_by(known) {
            continue; // This disk tells the two names apart.
        }
        planted.write("beside.txt", "one\n");
        let mut shown = planted.shown(&["beside.txt"]);
        planted.remove("beside.txt");
        shown[0].path = on_disk.to_string();
        let changed = json!({"state": "changed", "paths": [on_disk]});
        planted.refuses(changed, || planted.press(shown));
    }
}
