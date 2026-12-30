#![expect(
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::{Value, json};

use super::super::started_work_file::tests::{Desk, commit, git, write};
use super::{WorktreeFileCompare, WorktreeFileCompareInput};

const LINES: &str = "one\ntwo\nthree\nfour\nfive\n";

fn compared(desk: &Desk, folders: [&str; 3], path: &str) -> Value {
    let [asked, here, there] = folders.map(|folder| desk.root.join(folder));
    let asked = json!({ "repositoryPath": asked, "here": here, "there": there, "path": path });
    let input: WorktreeFileCompareInput = serde_json::from_value(asked).unwrap();
    let budget = Budget::of(WorktreeFileCompare::DEADLINE);
    let answer = Fetches::<WorktreeFileCompare>::fetch(&desk.reads, input, &budget);
    serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
}

/// A second worktree that somebody made by hand, which is no task of Atlas's.
fn with_another(desk: &Desk) {
    let place = desk.root.join("other");
    let shop = desk.root.join("shop");
    let place = place.to_str().unwrap();
    git(&shop, &["worktree", "add", "-q", "-b", "other", place]);
}

fn added(side: &Value) -> Vec<&str> {
    let rows = side["file"]["shows"]["rows"].as_array().unwrap();
    let lines = rows.iter().map(|row| &row["line"]);
    let added = lines.filter(|line| line["change"] == "added");
    added.map(|line| line["text"].as_str().unwrap()).collect()
}

#[test]
fn worktree_file_compare_answers_what_each_side_changed_committed_or_not() {
    let desk = Desk::with(&[("src/a.ts", LINES)]);
    with_another(&desk);
    write(&desk.task(), "src/a.ts", &LINES.replace("two", "2"));
    let other = desk.root.join("other");
    write(&other, "src/a.ts", &LINES.replace("two", "zwei"));
    commit(&other, "zwei");
    let answer = compared(&desk, ["shop", "task", "other"], "src/a.ts");
    assert_eq!(added(&answer["here"]), ["2"]);
    assert_eq!(added(&answer["there"]), ["zwei"]);
    assert_eq!(answer["hadOneText"], json!(true));
}

#[test]
fn old_line_numbers_are_one_only_where_both_began_from_one_text() {
    let desk = Desk::with(&[("a.ts", LINES), ("b.ts", LINES)]);
    let shop = desk.root.join("shop");
    write(&shop, "a.ts", &format!("zero\n{LINES}"));
    commit(&shop, "main went on");
    with_another(&desk);
    for name in ["a.ts", "b.ts", "new.ts"] {
        for folder in [desk.task(), desk.root.join("other")] {
            write(&folder, name, "mine\n");
        }
    }
    let one_text = |path| compared(&desk, ["shop", "task", "other"], path)["hadOneText"].clone();
    assert_eq!(
        one_text("a.ts"),
        json!(false),
        "main changed it between the two"
    );
    assert_eq!(one_text("b.ts"), json!(true), "main went on elsewhere");
    assert_eq!(one_text("new.ts"), json!(true), "both made it");
}

/// By `git diff`'s own way of telling lines these two stand apart, and the merge stops.
#[test]
fn the_lines_are_told_as_a_merge_tells_them() {
    let one = |name: u32, call: &str| {
        format!(
            "function f{name}() {{\n  const x = 3;\n  if (x) {{\n    {call}();\n  }}\n  return x;\n}}\n\n"
        )
    };
    let was = [one(0, "go"), one(1, "go"), one(2, "go")].concat();
    let desk = Desk::with(&[("a.ts", &was)]);
    with_another(&desk);
    let other = desk.root.join("other");
    let moved_on = [one(1, "go"), one(2, "go"), one(14, "go")].concat();
    write(&desk.task(), "a.ts", &moved_on);
    write(&other, "a.ts", &was.replacen("go", "stop", 1));
    let taken_away = || {
        let answer = compared(&desk, ["shop", "task", "other"], "a.ts");
        let rows = answer["here"]["file"]["shows"]["rows"].as_array().unwrap();
        let lines = rows.iter().map(|row| &row["line"]);
        let removed = lines.filter(|line| line["change"] == "removed");
        removed
            .map(|line| line["before"].as_u64().unwrap())
            .collect::<Vec<_>>()
    };
    let changed_there = 4;
    assert!(
        taken_away().contains(&changed_there),
        "the merge stops here"
    );
    git(
        &desk.root.join("shop"),
        &["config", "diff.algorithm", "myers"],
    );
    assert!(
        !taken_away().contains(&changed_there),
        "the person's own way"
    );
}

#[test]
fn a_listed_worktree_whose_folder_was_deleted_says_so() {
    let desk = Desk::with(&[("a.ts", LINES)]);
    with_another(&desk);
    write(&desk.task(), "a.ts", "mine\n");
    std::fs::remove_dir_all(desk.root.join("other")).unwrap();
    let answer = compared(&desk, ["shop", "task", "other"], "a.ts");
    assert_eq!(
        answer["there"],
        json!({ "kind": "not-read", "why": "gone" })
    );
    assert_eq!(answer["hadOneText"], json!(false));
}

#[test]
fn only_a_worktree_git_lists_is_read_and_a_secret_is_named_alone() {
    let desk = Desk::with(&[(".env", "TOKEN=hunter2\n")]);
    with_another(&desk);
    git(
        &desk.root,
        &[
            "clone",
            "-q",
            desk.root.join("shop").to_str().unwrap(),
            "clone",
        ],
    );
    write(&desk.task(), ".env", "TOKEN=hunter2\nmore\n");
    write(&desk.root.join("clone"), ".env", "TOKEN=hunter2\nmore\n");
    for folders in [["shop", "task", "clone"], ["shop", "home", "other"]] {
        let answer = compared(&desk, folders, ".env");
        assert_eq!(answer, json!({ "kind": "no-such-worktree" }), "{folders:?}");
    }
    let unread = compared(&desk, ["home", "task", "other"], ".env");
    assert_eq!(unread, json!({ "kind": "unread", "why": "no-repository" }));
    let answer = compared(&desk, ["shop", "task", "other"], ".env");
    assert!(!answer.to_string().contains("hunter2"), "{answer}");
    assert_eq!(answer["here"]["file"]["shows"]["why"], "secret-name");
    assert_eq!(answer["there"], json!({ "kind": "no-longer-changed" }));
}
