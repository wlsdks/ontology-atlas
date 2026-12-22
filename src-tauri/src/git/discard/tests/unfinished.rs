//! Atlas ends while a file is aside, and what the next run finds.

use std::process::Command;

use super::*;
use crate::git::discard::last_commit::write;
use crate::git::held_text::{Act, git_held_text, git_held_texts};

const PLANTED: &str = "ATLAS_TEST_ENDS_IN";

/// What another process of these tests does until it ends in the middle; nothing in an ordinary run.
#[test]
fn ends_in_the_middle() {
    let Ok(asked) = std::env::var(PLANTED) else {
        return;
    };
    let mut asked = asked.split('|');
    let (work, path) = (PathBuf::from(asked.next().unwrap()), asked.next().unwrap());
    let _aside = Aside::take(&work, path, Act::Discard).unwrap();
    if asked.next() == Some("written") {
        write(&work, "HEAD", path, true).unwrap();
    }
    // Drops nothing, as a process that is killed.
    std::process::exit(0);
}

fn atlas_ends(planted: &Planted, path: &str, when: &str) {
    let test = "git::discard::tests::unfinished::ends_in_the_middle";
    let mut run = Command::new(std::env::current_exe().unwrap());
    run.args([test, "--exact", "--nocapture"]);
    run.env(PLANTED, format!("{}|{path}|{when}", planted.vault()));
    assert!(run.output().unwrap().status.success());
    let aside = asides(planted);
    assert_eq!(aside.len(), 1, "it ended with the file aside");
}

/// The folders of files aside.
fn asides(planted: &Planted) -> Vec<PathBuf> {
    let entries = fs::read_dir(&planted.work).unwrap().flatten();
    entries
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(".atlas-"))
        .map(|entry| entry.path())
        .collect()
}

#[test]
fn a_file_that_was_aside_when_atlas_ended_is_in_its_place_at_the_next_question() {
    let planted = repository(&[("src/deep/a.txt", "one\n"), ("b.txt", "one\n")]);
    planted.write("src/deep/a.txt", "mine\n");
    planted.write("b.txt", "two\n");
    let before = planted.world();
    let held = || {
        git_held_texts(planted.vault()).unwrap();
    };
    let ask = || {
        planted.question("b.txt");
    };
    let next: [&dyn Fn(); 2] = [&held, &ask];
    for read in next {
        atlas_ends(&planted, "src/deep/a.txt", "aside");
        let kept = asides(&planted)[0].join("file/src/deep/a.txt");
        assert_eq!(fs::read_to_string(kept).unwrap(), "mine\n");
        assert!(!planted.exists("src/deep/a.txt"));
        read();
        assert_eq!(planted.world(), before);
        assert_eq!(planted.offered_row("src/deep/a.txt")["canDiscard"], true);
    }
}

#[test]
fn a_file_that_git_had_replaced_when_atlas_ended_can_be_put_back() {
    let planted = repository(&[("a.txt", "one\n"), (".env", "TOKEN=\n")]);
    for (path, mine) in [("a.txt", "mine\n"), (".env", "TOKEN=hunter2\n")] {
        planted.write(path, mine);
        atlas_ends(&planted, path, "written");
        let listed = json!(git_held_texts(planted.vault()).unwrap());
        assert!(asides(&planted).is_empty());
        let file = &listed[0]["files"][0];
        assert_eq!(file["path"], path);
        assert_eq!(file["withheld"], path == ".env");
        let number = number_of(&file["putBack"]);
        let text = git_held_text(planted.vault(), number).unwrap();
        assert_eq!(text.as_deref(), (path == "a.txt").then_some(mine));
        assert_eq!(planted.put_back(number)["state"], "back");
        assert_eq!(planted.text(path), mine);
    }
}

fn number_of(value: &Value) -> u32 {
    u32::try_from(value.as_u64().unwrap()).unwrap()
}

/// Somebody wrote the file since, and both texts stand.
#[test]
fn a_file_written_since_atlas_ended_is_not_replaced() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    atlas_ends(&planted, "a.txt", "aside");
    planted.write("a.txt", "newer\n");
    let listed = json!(git_held_texts(planted.vault()).unwrap());
    let number = number_of(&listed[0]["putBack"]);
    assert_eq!(planted.put_back(number)["state"], "changedSince");
    assert_eq!(planted.text("a.txt"), "newer\n");
    let text = git_held_text(planted.vault(), number).unwrap();
    assert_eq!(text.as_deref(), Some("mine\n"));
}

#[test]
fn a_file_there_is_no_room_for_stays_aside_whole() {
    let planted = repository(&[(".env", "TOKEN=\n")]);
    let mine = too_much(&planted, ".env");
    atlas_ends(&planted, ".env", "written");
    let listed = json!(git_held_texts(planted.vault()).unwrap());
    assert_eq!(listed, json!([]));
    let kept = asides(&planted)[0].join("file/.env");
    assert_eq!(fs::read_to_string(kept).unwrap(), mine);
}

/// Another Atlas on this computer, in the middle of its act.
#[test]
fn a_file_that_a_running_atlas_has_aside_is_not_touched() {
    let planted = repository(&[("a.txt", "one\n")]);
    let aside = Aside::take(&planted.work, "a.txt", Act::Discard).unwrap();
    assert!(Aside::unfinished(&planted.work).is_empty());
    assert!(planted.exists(aside.path()));
    aside.give_back().unwrap();
    assert!(asides(&planted).is_empty());
}

/// Rules that name a file by its whole path do not reach it in the folder; that all of it is
/// ignored does, whatever the rules of the file itself say.
#[test]
fn another_programs_git_add_takes_nothing_of_a_file_aside() {
    let planted = repository(&[
        ("conf/.gitignore", "/key.txt\n"),
        ("conf/key.txt", "KEY=\n"),
        (".env", "TOKEN=\n"),
        ("plain.txt", "one\n"),
    ]);
    planted.write("conf/.gitignore", "!*\n");
    for path in ["conf/key.txt", ".env", "plain.txt", "conf/.gitignore"] {
        planted.write(path, "!*\n");
        let aside = Aside::take(&planted.work, path, Act::Discard).unwrap();
        planted.git(&["add", "--all"]);
        let names = planted.git(&["ls-files"]);
        assert!(!names.contains("atlas-aside"), "{path}: {names}");
        assert!(!names.lines().any(|name| name == path));
        aside.give_back().unwrap();
        planted.git(&["reset", "-q"]);
    }
}
