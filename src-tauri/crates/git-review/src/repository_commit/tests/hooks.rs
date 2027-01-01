//! What a hook, or another program while one runs, puts into a commit beside what was chosen.

use shown_changes::test_support::Scratch;
use std::os::unix::fs::PermissionsExt;

use super::*;

impl Planted {
    pub(super) fn hook(&self, name: &str, body: &str) {
        let file = format!(".git/hooks/{name}");
        self.write(&file, format!("#!/bin/sh\n{body}\n"));
        let runnable = fs::Permissions::from_mode(0o755);
        fs::set_permissions(self.work.join(file), runnable).unwrap();
    }
}

pub(super) fn three_edits(label: &str, hook: &str) -> Planted {
    let files = [("a.txt", "one\n"), ("b.txt", "one\n"), ("c.txt", "one\n")];
    let planted = Planted::with_a_name(label, &files);
    planted.write("a.txt", "two\n");
    planted.write("b.txt", "two\n");
    planted.write("new.txt", "new\n");
    planted.hook("pre-commit", hook);
    planted
}

/// The answer names `also` beside the chosen files. Afterwards no file of the commit is staged, and
/// a plain commit of one other file changes only that one.
#[track_caller]
fn names_also(planted: &Planted, answer: &Value, also: &[&str]) {
    assert_eq!(answer["state"], "committed", "{answer}");
    let named: Vec<&str> = answer["alsoHeld"]
        .as_array()
        .unwrap()
        .iter()
        .map(|file| file["path"].as_str().unwrap())
        .collect();
    assert_eq!(named, also);
    assert_eq!(answer["files"], json!(planted.last_commit().len()));
    assert_eq!(answer["stillStaged"], json!([]));
    let staged = planted.git(&["diff", "--cached", "--name-only"]);
    assert_eq!(staged, "", "the index is behind the commit");
    planted.write(".git/hooks/pre-commit", "#!/bin/sh\n");
    planted.write("next.txt", "next\n");
    planted.git(&["add", "next.txt"]);
    planted.git(&["commit", "-qm", "next"]);
    assert_eq!(planted.last_commit(), ["A next.txt"]);
}

#[test]
fn a_hook_that_formats_a_chosen_file_is_named_and_leaves_it_committed() {
    for is_staged in [false, true] {
        let planted = three_edits("commit-formats", "echo formatted > a.txt; git add a.txt");
        if is_staged {
            planted.git(&["add", "a.txt"]);
        }
        let answer = planted.commit(&["a.txt", "new.txt"]);
        assert_eq!(planted.git(&["show", "HEAD:a.txt"]), "formatted");
        names_also(&planted, &answer, &["a.txt"]);
        assert_eq!(planted.status(), [" M b.txt"]);
    }
}

#[test]
fn a_hook_that_adds_and_updates_other_files_is_named() {
    let hook = "echo made > made.txt; echo three > c.txt; git add made.txt c.txt";
    let planted = three_edits("commit-adds", hook);
    let answer = planted.commit(&["a.txt"]);
    assert_eq!(planted.last_commit(), ["M a.txt", "M c.txt", "A made.txt"]);
    names_also(&planted, &answer, &["c.txt", "made.txt"]);
    assert_eq!(planted.status(), [" M b.txt", "?? new.txt"]);
}

/// What the person staged of a file they did not tick is theirs, also when a hook commits the file.
#[test]
fn a_hook_that_commits_a_file_staged_otherwise_leaves_the_persons_part_staged() {
    let planted = three_edits("commit-adds-staged", "echo hook > c.txt; git add c.txt");
    planted.write("c.txt", "mine\n");
    planted.git(&["add", "c.txt"]);
    let answer = planted.commit(&["a.txt"]);
    assert_eq!(
        answer["alsoHeld"],
        json!([{ "path": "c.txt", "oldPath": null }])
    );
    assert_eq!(planted.git(&["show", ":c.txt"]), "mine");
}

/// Git reads the files before the hook, so a later write stays out unless a hook stages it.
#[test]
fn a_write_while_a_hook_runs_is_named_when_it_goes_in() {
    // Another program writes once the hook says that it runs, and the hook waits for it.
    let wait = format!("touch .git/hook-runs; {}", Scratch::until(".git/written"));
    for (stages, also) in [("true", &[][..]), ("git add -u", &["a.txt", "b.txt"])] {
        let planted = three_edits("commit-written", &format!("{wait}; {stages}"));
        let shown = planted.shown(&["a.txt"]);
        let work = planted.work.as_path();
        let answer = std::thread::scope(|scope| {
            scope.spawn(|| {
                wait_for(&work.join(".git/hook-runs"));
                fs::write(work.join("a.txt"), "written meanwhile\n").unwrap();
                fs::write(work.join(".git/written"), "").unwrap();
            });
            planted.press(shown)
        });
        let held = planted.git(&["show", "HEAD:a.txt"]);
        let expected = if also.is_empty() {
            "two"
        } else {
            "written meanwhile"
        };
        assert_eq!(held, expected);
        names_also(&planted, &answer, also);
        assert_eq!(
            fs::read_to_string(planted.work.join("a.txt")).unwrap(),
            "written meanwhile\n"
        );
    }
}

pub(super) fn wait_for(file: &std::path::Path) {
    let started = Instant::now();
    while !file.exists() {
        assert!(started.elapsed() < Duration::from_secs(60), "{file:?}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn a_hook_that_empties_the_index_is_named_with_every_file_it_took_out() {
    let planted = three_edits("commit-empties", "git rm -rq --cached .");
    planted.git(&["add", "b.txt"]);
    let answer = planted.commit(&["a.txt", "new.txt"]);
    assert_eq!(planted.last_commit(), ["D a.txt", "D b.txt", "D c.txt"]);
    let named = answer["alsoHeld"].as_array().unwrap();
    let named: Vec<&Value> = named.iter().map(|file| &file["path"]).collect();
    assert_eq!(named, ["a.txt", "b.txt", "c.txt", "new.txt"]);
    // Every text still stands, and what the person had staged is staged.
    assert_eq!(
        planted.status(),
        ["A  b.txt", "?? a.txt", "?? c.txt", "?? new.txt"]
    );
    assert_eq!(fs::read(planted.work.join("a.txt")).unwrap(), b"two\n");
}

#[test]
fn a_hook_that_takes_a_chosen_file_out_again_is_named() {
    let planted = three_edits("commit-takes-out", "git reset -q -- a.txt");
    let answer = planted.commit(&["a.txt", "b.txt"]);
    assert_eq!(planted.last_commit(), ["M b.txt"]);
    assert_eq!(answer["files"], 1);
    names_also(&planted, &answer, &["a.txt"]);
}

/// A `post-commit` that amends leaves another commit than Git made first.
#[test]
fn a_hook_that_amends_the_commit_is_named_by_what_stands() {
    let planted = three_edits("commit-amends", "true");
    let amend = "[ -e .git/amended ] && exit 0; touch .git/amended; echo made > made.txt; \
                 unset GIT_INDEX_FILE; git add made.txt; git commit -q --amend --no-edit";
    planted.hook("post-commit", amend);
    let answer = planted.commit(&["a.txt"]);
    assert_eq!(answer["hash"], json!(planted.git(&["rev-parse", "HEAD"])));
    names_also(&planted, &answer, &["made.txt"]);
}

#[test]
fn a_renamed_file_a_hook_edits_is_named_by_both_its_names() {
    let text = numbered(20);
    let planted = Planted::with_a_name("commit-hook-rename", &[("old.txt", text.as_str())]);
    planted.git(&["mv", "old.txt", "new.txt"]);
    planted.hook("pre-commit", "echo more >> new.txt; git add new.txt");
    let answer = planted.commit(&["new.txt"]);
    assert_eq!(
        answer["alsoHeld"],
        json!([{ "path": "new.txt", "oldPath": "old.txt" }])
    );
    assert_eq!(answer["files"], 1);
}

#[test]
fn a_commit_sends_nothing_whatever_the_settings() {
    let planted = three_edits("commit-sends-nothing", "true");
    let folder = test_folder::TestFolder::new("commit-origin");
    planted.git_in(&folder, &["init", "-q", "--bare", "-b", "main", "."]);
    planted.git(&["remote", "add", "origin", &folder.to_string_lossy()]);
    planted.git(&["push", "-q", "-u", "origin", "main"]);
    planted.git(&["config", "push.default", "matching"]);
    planted.hook("pre-push", "touch .git/pre-push-ran");
    let sent = planted.git_in(&folder, &["for-each-ref"]);
    let answer = planted.commit(&["a.txt"]);
    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(planted.git_in(&folder, &["for-each-ref"]), sent);
    assert!(!planted.work.join(".git/pre-push-ran").exists());
}

/// Nobody may take a commit for exactly what was chosen when its content could not be read.
#[test]
fn a_commit_that_cannot_be_compared_is_said_to_be_made() {
    let planted = three_edits("commit-unreadable", "true");
    // The object of a tree the comparison reads is gone by the time Git ended.
    let lose = "f=$(git rev-parse HEAD^{tree} | sed 's,^..,.git/objects/&/,'); rm -f \"$f\"";
    planted.hook("post-commit", lose);
    let shown = planted.shown(&["a.txt"]);
    let answer = git_commit_chosen(
        planted.vault(),
        "x".to_string(),
        None,
        Some("main".to_string()),
        shown,
    );
    let said = answer.expect_err("the comparison fails");
    assert!(said.starts_with("commit-made-not-compared: "), "{said}");
    assert_eq!(planted.git(&["rev-list", "--count", "HEAD"]), "2");
}

/// The expected ids are of this write as well, so the comparison after the commit would not find it.
#[test]
fn a_write_while_the_ids_are_taken_is_refused() {
    let planted = three_edits("commit-write-before-ids", "true");
    let shown = planted.shown(&["a.txt"]);
    let folder = test_folder::TestFolder::new("commit-write-before-ids-git");
    let path = std::env::var("PATH").unwrap();
    let written = planted.work.join("a.txt");
    let git = format!(
        "case \"$*\" in *--info-only*) echo meanwhile > '{}';; esac\nPATH='{path}' exec git \"$@\"",
        written.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &git);
    let refused = json!({ "state": "changed", "paths": ["a.txt"] });
    planted.refuses(refused, || {
        let own_git = git_calls::test_git::stand_in::install(&folder, Duration::from_mins(1));
        let answer = planted.press(shown);
        drop(own_git);
        answer
    });
}

#[test]
fn what_a_hook_printed_is_told_without_its_secret() {
    let hook = "echo 'found token=sk-madeup0123456789abcdef' >&2; echo 'not committed' >&2; exit 1";
    let planted = three_edits("commit-hook-secret", hook);
    let answer = planted.commit(&["a.txt"]);
    assert_eq!(answer["by"], "hook", "{answer}");
    assert_eq!(
        answer["output"],
        json!(["found token=••••", "not committed"])
    );
}
