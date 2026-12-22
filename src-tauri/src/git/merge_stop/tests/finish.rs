//! The commit that ends a merge.

use super::*;

/// As the page sends it: every file with the stamp it was shown with.
pub(super) fn finish(planted: &Planted) -> Value {
    let shown = stopped(planted);
    finish_as_shown(planted, &shown)
}

fn finish_as_shown(planted: &Planted, shown: &Value) -> Value {
    let files = shown["files"].as_array().into_iter().flatten();
    let files = files.map(|file| serde_json::from_value(file.clone()).unwrap());
    json!(git_merge_finish(planted.vault(), files.collect()).unwrap())
}

fn parents(planted: &Planted) -> usize {
    let parents = planted.git(&["log", "-1", "--format=%P"]);
    parents.split(' ').count()
}

/// The commits are Mina's on every computer, whatever its settings are.
pub(super) fn with_a_name(planted: &Planted) {
    planted.git(&["config", "user.name", "Mina"]);
    planted.git(&["config", "user.email", "mina@example.invalid"]);
}

fn picture_and_text(label: &str) -> Planted {
    let sides = Sides {
        before: &[("a.png", "\0one"), ("a.md", COMMON), ("gone.txt", COMMON)],
        ours: &[
            Write("a.png", b"\0ours"),
            Write("a.md", OURS),
            Write("gone.txt", OURS),
        ],
        theirs: &[
            Write("a.png", b"\0theirs"),
            Write("a.md", THEIRS),
            Remove("gone.txt"),
        ],
    };
    let planted = sides.stop(label);
    with_a_name(&planted);
    planted
}

#[test]
fn an_untouched_picture_refuses_the_commit_and_the_last_choice_is_in_it() {
    let planted = picture_and_text("finish-picture");
    planted.write("a.md", "Heading\n=======\n\nboth\n");
    choose(&planted, "gone.txt", Choice::Delete);
    let before = Whole::of(&planted);
    assert_eq!(
        finish(&planted),
        json!({"state": "notReady", "paths": ["a.png"]})
    );
    assert_eq!(Whole::of(&planted), before);
    choose(&planted, "a.png", Choice::Ours);
    choose(&planted, "a.png", Choice::Theirs);
    let answer = finish(&planted);
    assert_eq!(answer["state"], "committed", "{answer}");
    assert_eq!(answer["alsoHeld"], json!([]));
    assert_eq!(answer["hash"], planted.git(&["rev-parse", "HEAD"]));
    assert_eq!(parents(&planted), 2);
    let of = |name: &str| planted.git(&["rev-parse", name]);
    assert_eq!(of("HEAD:a.png"), of("side:a.png"));
    assert_eq!(
        planted.git(&["show", "HEAD:a.md"]),
        "Heading\n=======\n\nboth"
    );
    assert_eq!(
        planted.git(&["ls-tree", "--name-only", "HEAD", "gone.txt"]),
        ""
    );
    assert_eq!(
        planted.git(&["log", "-1", "--format=%B"]),
        "Merge branch 'side'"
    );
    assert_as_committed(&planted);
    assert_eq!(stopped(&planted), Value::Null);
}

#[test]
fn a_file_with_a_mark_left_is_not_ready_and_one_written_since_is_named() {
    let planted = picture_and_text("finish-changed");
    choose(&planted, "a.png", Choice::Ours);
    choose(&planted, "gone.txt", Choice::Keep);
    planted.write("a.md", "one\nboth\n>>>>>>> side\n");
    assert_eq!(
        finish(&planted),
        json!({"state": "notReady", "paths": ["a.md"]})
    );
    planted.write("a.md", "one\nboth\n");
    let shown = stopped(&planted);
    assert_eq!(shown["ready"], true);
    planted.write("a.md", "one\nboth!\n");
    let before = Whole::of(&planted);
    let changed = json!({"state": "changed", "paths": ["a.md"]});
    assert_eq!(finish_as_shown(&planted, &shown), changed);
    // A file the page did not send was not shown.
    let of_none = finish_as_shown(&planted, &Value::Null);
    assert_eq!(of_none["paths"], json!(["a.md", "a.png", "gone.txt"]));
    assert_eq!(Whole::of(&planted), before);
}

/// Git takes the choice for a folder of another repository from the index alone.
#[test]
fn a_chosen_commit_of_another_repository_is_committed_and_not_the_one_on_disk() {
    let planted = Planted::new("finish-nested", &[("a.txt", "one\n")]);
    with_a_name(&planted);
    let folder = planted.nested("lib");
    planted.commit_all("with another repository");
    for (branch, text) in [("side", "theirs\n"), ("main", "ours\n")] {
        if branch == "side" {
            planted.git(&["switch", "-qc", branch]);
        } else {
            planted.git(&["switch", "-q", branch]);
            planted.git_in(&folder, &["checkout", "-q", "--detach", "HEAD~1"]);
        }
        fs::write(folder.join("inner.txt"), text).unwrap();
        planted.commit_in(&folder);
        planted.commit_all(branch);
    }
    assert!(!planted.tries(&["merge", "side"]));
    assert_eq!(file(&planted, "lib")["shape"], "pickSide");
    assert_eq!(finish(&planted)["state"], "notReady");
    assert_eq!(choose(&planted, "lib", Choice::Theirs)["state"], "settled");
    assert_eq!(settled(&planted, "lib"), "theirs");
    assert_eq!(finish(&planted)["state"], "committed");
    let of = |name: &str| planted.git(&["rev-parse", name]);
    assert_eq!(of("HEAD:lib"), of("side:lib"));
}

#[test]
fn a_merge_of_two_branches_is_one_commit_with_three_parents() {
    let planted = Planted::new("finish-several", &[("a.txt", COMMON)]);
    with_a_name(&planted);
    for name in ["first", "second"] {
        planted.git(&["switch", "-qc", name, "main"]);
        planted.write(&format!("{name}.txt"), "one\n");
        planted.commit_all(name);
    }
    planted.git(&["switch", "-q", "main"]);
    planted.write("own.txt", "own\n");
    planted.commit_all("own");
    planted.git(&["merge", "--no-commit", "first", "second"]);
    assert_eq!(finish(&planted)["state"], "committed");
    assert_eq!(parents(&planted), 3);
}

#[test]
fn nothing_but_a_merge_is_finished() {
    let planted = Planted::unborn("finish-other");
    planted.two_sides("a.txt");
    with_a_name(&planted);
    let changed = json!({"state": "changed", "paths": []});
    assert_eq!(finish(&planted), changed);
    planted.tries(&["cherry-pick", "side"]);
    planted.write("a.txt", "one\nboth\nthree\n");
    planted.git(&["add", "a.txt"]);
    let before = Whole::of(&planted);
    let answer = finish(&planted);
    assert_eq!(
        answer,
        json!({"state": "operation", "operation": "cherry-pick"})
    );
    assert_eq!(Whole::of(&planted), before);
}

#[cfg(unix)]
#[test]
fn a_hook_that_says_no_leaves_the_merge_as_it_stood() {
    use std::os::unix::fs::PermissionsExt;
    let planted = picture_and_text("finish-hook");
    choose(&planted, "a.png", Choice::Theirs);
    choose(&planted, "gone.txt", Choice::Keep);
    planted.write("a.md", "both\n");
    let hook = planted.work.join(".git/hooks/pre-commit");
    planted.write(".git/hooks/pre-commit", "#!/bin/sh\necho no >&2\nexit 1\n");
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    let before = Whole::of(&planted);
    let answer = finish(&planted);
    assert_eq!(
        (&answer["state"], &answer["by"]),
        (&json!("refused"), &json!("hook"))
    );
    assert_eq!(Whole::of(&planted), before);
    assert_eq!(stopped(&planted)["ready"], true);
}
