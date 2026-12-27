//! Files of the folder that are no Markdown: one is copied as a tool is about to write it.

use std::fs;

use agent_undo::{FileChange, HeldBack, ShownText};

use super::tests::{Folder, begins, files_below, given, holds, runs, said_to_have_written, writes};
use super::*;

fn changes(folder: &Folder) -> Vec<(String, FileChange)> {
    let groups = folder.changes("one").groups.into_iter();
    let files = groups.flat_map(|group| group.files);
    files.map(|file| (file.path, file.change)).collect()
}

#[test]
fn a_data_file_that_a_tool_wrote_is_listed_and_goes_back() {
    let folder = Folder::new();
    folder.write("data.csv", "a,b\r\n1,2\n");
    folder.write("theirs.csv", "x\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "data.csv", "a,b\n");
    writes(&folder, &mut keeper, "made.json", "{}");
    folder.write("theirs.csv", "saved elsewhere\n");
    keeper.end();
    assert_eq!(
        changes(&folder),
        [
            ("data.csv".to_owned(), FileChange::Modified),
            ("made.json".to_owned(), FileChange::Created),
        ]
    );
    assert!(folder.undoes("one", None).refused.is_empty());
    assert_eq!(folder.read("data.csv"), "a,b\r\n1,2\n");
    assert!(!folder.exists("made.json"));
    assert_eq!(folder.read("theirs.csv"), "saved elsewhere\n");
}

#[test]
fn a_data_file_that_a_tool_took_away_comes_back() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("moves", given("data.csv"));
    folder.remove("data.csv");
    let gone = Rewrote {
        path: "data.csv",
        before: Some(b"1\n"),
        before_is: BeforeIs::AsItStood,
        after: None,
    };
    keeper.ended("moves", Some(&gone), Receipts::default());
    keeper.end();
    folder.undoes("one", None);
    assert_eq!(folder.read("data.csv"), "1\n");
}

#[test]
fn a_data_file_that_the_person_changed_since_is_not_written_over() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "data.csv", "2\n");
    keeper.end();
    folder.write("data.csv", "mine\n");
    let undone = folder.undoes("one", None);
    assert_eq!(undone.refused[0].files[0].reason, HeldBack::Edited);
    assert_eq!(folder.read("data.csv"), "mine\n");
}

#[test]
fn what_the_person_saved_in_a_data_file_under_a_write_is_what_comes_back() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "data.csv", "2\n");
    folder.write("data.csv", "mine\n");
    writes(&folder, &mut keeper, "data.csv", "3\n");
    keeper.end();
    let last = folder.changes("one").groups.pop().unwrap();
    folder.undoes("one", Some(last.id));
    assert_eq!(folder.read("data.csv"), "mine\n");
}

#[test]
fn a_data_file_of_one_turn_is_no_change_of_the_next() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "data.csv", "2\n");
    begins(&mut keeper);
    folder.write("data.csv", "mine\n");
    writes(&folder, &mut keeper, "note.md", "the agent's");
    keeper.end();
    let all = folder.changes("one");
    let files: Vec<_> = all
        .groups
        .iter()
        .map(|group| group.files[0].path.as_str())
        .collect();
    assert_eq!(files, ["data.csv", "note.md"]);
    assert!(all.cannot_tell.is_empty() && all.changed_by_others.is_empty());
}

#[test]
fn a_command_that_changes_a_copied_file_is_asked_about_with_both_texts() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "data.csv", "2\n");
    runs(&mut keeper, "sorts", || folder.write("data.csv", "3\n"));
    keeper.end();
    let doubts = folder.changes("one").cannot_tell;
    assert_eq!(doubts.len(), 1);
    let text = |text: &str| ShownText::Text { text: text.into() };
    assert_eq!(
        (&doubts[0].before, &doubts[0].after),
        (&text("2\n"), &text("3\n"))
    );
}

#[test]
fn a_file_with_secrets_is_named_and_never_copied() {
    let folder = Folder::new();
    for place in [".claude", "node_modules", "config"] {
        fs::create_dir(folder.root().join(place)).unwrap();
    }
    let named = [
        ".claude/settings.json",
        ".env",
        "config/auth.json",
        "node_modules/a.js",
        "secrets.yaml",
    ];
    for name in named {
        folder.write(name, "hidden-before");
    }
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    for name in named {
        writes(&folder, &mut keeper, name, "hidden-after");
    }
    keeper.end();
    let changes = folder.changes("one");
    assert!(changes.groups.is_empty());
    let mut doubts = changes.cannot_tell;
    doubts.sort_by(|one, other| one.file.path.cmp(&other.file.path));
    let paths: Vec<_> = doubts
        .iter()
        .map(|doubt| doubt.file.path.as_str())
        .collect();
    assert_eq!(paths, named);
    for doubt in &doubts {
        assert_eq!(doubt.before, ShownText::NotKept);
        assert_eq!(doubt.after, ShownText::NotKept);
        let undone = folder.undoes("one", Some(doubt.id.clone()));
        assert!(undone.restored.is_empty() && undone.refused.len() == 1);
        assert_eq!(folder.read(&doubt.file.path), "hidden-after");
    }
    let kept = files_below(&super::tests::stores());
    assert!(!kept.iter().any(|text| holds(text, "hidden-")));
}

#[test]
fn a_secret_file_that_a_tool_made_is_named_and_stays() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, ".env", "hidden-made");
    writes(&folder, &mut keeper, ".env", "hidden-made-again");
    keeper.before_a_write("refused", given(".npmrc"));
    keeper.never_ran("refused");
    keeper.end();
    let doubts = folder.changes("one").cannot_tell;
    assert_eq!(
        doubts.len(),
        1,
        "one row, and none for a call that never ran"
    );
    assert_eq!(doubts[0].file.change, FileChange::Created);
    folder.undoes("one", Some(doubts[0].id.clone()));
    assert!(folder.exists(".env"));
}

#[test]
fn a_helper_that_goes_on_into_the_next_turn_has_its_data_file_copied_there() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("helper", given("data.csv"));
    let goes_on = ["helper".to_owned()];
    keeper.begin(&goes_on, LeftRunning::Nothing).unwrap();
    folder.write("data.csv", "2\n");
    let rewrote = Rewrote {
        path: "data.csv",
        before: Some(b"1\n"),
        before_is: BeforeIs::AsItStood,
        after: Some(b"2\n"),
    };
    keeper.ended("helper", Some(&rewrote), Receipts::default());
    keeper.end();
    folder.undoes("one", None);
    let doubt = folder.changes("one").cannot_tell.pop();
    folder.undoes("one", doubt.map(|doubt| doubt.id));
    assert_eq!(folder.read("data.csv"), "1\n");
}

#[test]
fn a_write_that_took_the_persons_words_out_of_a_data_file_again_is_listed() {
    let folder = Folder::new();
    folder.write("data.csv", "1\n");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("data.csv", given("data.csv"));
    folder.write("data.csv", "mine\n");
    folder.write("data.csv", "1\n");
    said_to_have_written(&mut keeper, "data.csv", Some("mine\n"), "1\n");
    keeper.end();
    folder.undoes("one", None);
    assert_eq!(folder.read("data.csv"), "mine\n");
}
