//! Whether a text that the folder held once can still be given back from the list, though nobody can tell whose
//! it was.

use super::tests::{Folder, begins, runs};
use super::*;

/// The texts to which a press on an entry of the list leads.
fn given_back(folder: &Folder) -> Vec<String> {
    let doubts = folder.changes("one").cannot_tell.into_iter();
    let texts = doubts.map(|doubt| match doubt.before {
        agent_undo::ShownText::Text { text } => text,
        _ => String::new(),
    });
    texts.collect()
}

#[test]
fn words_that_a_look_found_are_given_back_whatever_the_next_command_leaves() {
    for (left, expected) in [("0", &["the person's"][..]), ("Q", &["0", "the person's"])] {
        let folder = Folder::new();
        folder.write("n.md", "0");
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        runs(&mut keeper, "first", || {});
        folder.write("n.md", "the person's");
        runs(&mut keeper, "second", || folder.write("n.md", left));
        keeper.end();
        assert_eq!(given_back(&folder), expected, "{left}");
        let newest = folder.changes("one").cannot_tell.pop().unwrap();
        folder.undoes("one", Some(newest.id));
        assert_eq!(folder.read("n.md"), "the person's");
    }
}

#[test]
fn words_saved_while_a_write_waited_are_given_back_where_it_left_the_text_of_before() {
    let folder = Folder::new();
    folder.write("n.md", "0");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    runs(&mut keeper, "command", || {});
    let paths = vec!["n.md".to_owned()];
    keeper.before_a_write("write", CallMay::ChangeFiles { paths });
    folder.write("n.md", "the person's");
    folder.write("n.md", "0");
    let rewrote = Rewrote {
        path: "n.md",
        before: Some(b"the person's"),
        before_is: BeforeIs::ItsWordsAlone,
        after: Some(b"0"),
    };
    keeper.ended("write", Some(&rewrote), Receipts::default());
    keeper.end();
    assert_eq!(given_back(&folder), ["the person's"]);
}

#[test]
fn what_commands_change_back_and_forth_is_told_once() {
    let folder = Folder::new();
    folder.write("n.md", "0");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    for number in 0..6 {
        runs(&mut keeper, &format!("there {number}"), || {
            folder.write("n.md", "1");
        });
        runs(&mut keeper, &format!("back {number}"), || {
            folder.write("n.md", "0");
        });
    }
    runs(&mut keeper, "makes", || folder.write("scratch.md", "x"));
    runs(&mut keeper, "takes away", || folder.remove("scratch.md"));
    assert_eq!(given_back(&folder), ["1"]);
    for number in 0..6 {
        for text in ["a", "b", "0"] {
            runs(&mut keeper, &format!("{text} {number}"), || {
                folder.write("n.md", text);
            });
        }
    }
    keeper.end();
    assert_eq!(given_back(&folder), ["1", "0", "a", "b"]);
}
