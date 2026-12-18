//! The held folder, a real repository and the answer a screen gets, without the bridge.

use std::path::Path;

use confined_files::VaultRoot;
use folder_answers::evidence::{DocDatesQuestion, DocDatesReply, EvidenceQuestion, EvidenceReply};
use open_folder::{Cancellation, FolderMessage, OpenFolder};

use super::*;

fn git(root: &Path, minute: u32, args: &[&str]) {
    let at = format!("2026-09-01T00:{minute:02}:00Z");
    let ran = std::process::Command::new("git")
        .args([
            "-c",
            "user.name=atlas test",
            "-c",
            "user.email=test@example.invalid",
        ])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(root)
        .env("GIT_AUTHOR_DATE", &at)
        .env("GIT_COMMITTER_DATE", &at)
        .output()
        .unwrap();
    assert!(ran.status.success(), "git {args:?}");
}

fn commit(root: &Path, minute: u32, files: &[(&str, &str)]) {
    for (path, text) in files {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
        git(root, minute, &["add", "--", path]);
    }
    git(root, minute, &["commit", "-qm", "change"]);
}

const PAY: &str = "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n";
const SHIP: &str = "---\nkind: capability\ntitle: Ship\npath: src/ship.ts\n---\n";

fn read(kept: &KeptDates, vault: &Path) -> GitRead {
    let mut folder = OpenFolder::new(VaultRoot::open(vault).unwrap(), 1);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    GitRead::of(kept, vault, EvidenceRows::of(&folder)).expect("history stood still")
}

#[test]
fn a_screen_learns_which_notes_fell_behind_their_code() {
    let root = crate::test_folder::TestFolder::canonical("evidence-answer");
    git(&root, 0, &["init", "-q", "-b", "main"]);
    commit(
        &root,
        1,
        &[("src/pay.ts", "pay(1)\n"), ("src/ship.ts", "ship(1)\n")],
    );
    commit(&root, 2, &[("docs/pay.md", PAY), ("docs/ship.md", SHIP)]);
    let kept = KeptDates::default();
    let vault = root.join("docs");

    let states = |read: &GitRead| evidence(&kept, read, &EvidenceQuestion::States);
    let fresh = read(&kept, &vault);
    let EvidenceReply::Measured { current, changed } = states(&fresh) else {
        panic!("a measured answer");
    };
    assert_eq!((current.len(), changed.len()), (2, 0));

    commit(
        &root,
        3,
        &[
            ("src/pay.ts", "pay(2)\n"),
            ("src/ship.ts", "// Ships.\nship(1)\n"),
        ],
    );
    let moved = read(&kept, &vault);
    let EvidenceReply::Measured { current, changed } = states(&moved) else {
        panic!("a measured answer");
    };
    assert_eq!(current.len(), 1);
    assert_eq!(changed[0].path, "src/pay.ts");
    let EvidenceReply::StaleNotes { notes } =
        evidence(&kept, &moved, &EvidenceQuestion::StaleNotes)
    else {
        panic!("stale notes");
    };
    assert_eq!(notes[0].path, "pay.md");

    let dates = doc_dates(&moved.rows, moved.facts(), &DocDatesQuestion::Dates);
    let DocDatesReply::Dates { commits } = dates else {
        panic!("dates");
    };
    assert_eq!(commits[0].notes, [0, 1]);
}

#[test]
fn a_folder_in_no_repository_is_unreadable_unless_no_note_cites_code() {
    let root = crate::test_folder::TestFolder::canonical("evidence-loose");
    std::fs::write(
        root.join("plain.md"),
        "---\nkind: domain\ntitle: Plain\n---\n",
    )
    .unwrap();
    let kept = KeptDates::default();
    let answer = |question| evidence(&kept, &read(&kept, &root), &question);
    assert_eq!(answer(EvidenceQuestion::States), EvidenceReply::NoPaths);
    std::fs::write(root.join("pay.md"), PAY).unwrap();
    assert_eq!(answer(EvidenceQuestion::States), EvidenceReply::Unreadable);
    assert_eq!(
        answer(EvidenceQuestion::StaleNotes),
        EvidenceReply::Unreadable
    );
}
