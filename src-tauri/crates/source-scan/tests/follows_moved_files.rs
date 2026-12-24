//! Where a file went, in a real repository.

#![expect(
    clippy::disallowed_methods,
    reason = "these tests make the folders a moved file goes to"
)]

mod support;

use hardened_git::{RepoPath, Repository};
use source_scan::{DATING_WINDOW_COMMITS, MovedFile, follow_moves};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use support::{Scratch, commit_all, git, write};

const TEXT: &str = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n";

fn repository(scratch: &Scratch) -> PathBuf {
    let repo = scratch.repository("repo");
    write(&repo, "src/pay.ts", TEXT);
    write(&repo, "src/other.ts", "another file\nwith its own\nlines\n");
    commit_all(&repo, "first");
    repo
}

fn moved(repo: &Path, from: &str, to: &str) -> String {
    let parent = Path::new(to).parent().expect("a folder");
    std::fs::create_dir_all(repo.join(parent)).expect("folder");
    git(repo, &["mv", from, to]);
    commit_all(repo, "moved")
}

fn follow(repo: &Path, path: &str) -> Option<MovedFile> {
    let path = RepoPath::new(path).expect("path");
    let gone = [path.clone()];
    let repository = Repository::at(repo);
    let head = repository.head().expect("read").expect("a commit");
    let mut found: HashMap<_, _> =
        follow_moves(&repository, &head, &gone, DATING_WINDOW_COMMITS).expect("followed");
    found.remove(&path)
}

fn later_names(found: &MovedFile) -> Vec<&str> {
    found.later_names.iter().map(RepoPath::as_str).collect()
}

#[test]
fn a_file_moved_edited_and_moved_again_is_found_and_dated_by_its_newest_change() {
    let scratch = Scratch::new("moved-twice");
    let repo = repository(&scratch);
    moved(&repo, "src/pay.ts", "lib/pay.ts");
    write(&repo, "lib/pay.ts", &TEXT.replace("eight", "nine"));
    commit_all(&repo, "edited");
    let last_move = moved(&repo, "lib/pay.ts", "core/money/pay.ts");

    let found = follow(&repo, "src/pay.ts").expect("found");
    assert_eq!(later_names(&found), ["lib/pay.ts", "core/money/pay.ts"]);
    assert_eq!(found.dated.commit.as_str(), last_move);

    write(&repo, "core/money/pay.ts", &TEXT.replace("one", "zero"));
    let edited = commit_all(&repo, "edited there");
    let found = follow(&repo, "src/pay.ts").expect("found");
    assert_eq!(found.dated.commit.as_str(), edited);
}

#[test]
fn a_deleted_file_went_nowhere_even_after_a_move() {
    let scratch = Scratch::new("moved-deleted");
    let repo = repository(&scratch);
    git(&repo, &["rm", "-q", "src/other.ts"]);
    commit_all(&repo, "deleted");
    assert_eq!(follow(&repo, "src/other.ts"), None);

    moved(&repo, "src/pay.ts", "lib/pay.ts");
    git(&repo, &["rm", "-q", "lib/pay.ts"]);
    commit_all(&repo, "deleted there");
    assert_eq!(follow(&repo, "src/pay.ts"), None);
}

#[test]
fn a_removal_not_committed_yet_is_not_a_move_of_long_ago() {
    let scratch = Scratch::new("moved-back");
    let repo = repository(&scratch);
    moved(&repo, "src/pay.ts", "lib/pay.ts");
    moved(&repo, "lib/pay.ts", "src/pay.ts");
    git(&repo, &["mv", "src/pay.ts", "lib/pay.ts"]);
    assert_eq!(follow(&repo, "src/pay.ts"), None);
}

#[test]
fn a_file_that_became_hidden_is_not_named() {
    let scratch = Scratch::new("moved-hidden");
    let repo = repository(&scratch);
    moved(&repo, "src/pay.ts", ".env.local");
    assert_eq!(follow(&repo, "src/pay.ts"), None);
}

#[test]
fn a_file_moved_on_a_merged_branch_is_followed() {
    let scratch = Scratch::new("moved-merged");
    let repo = repository(&scratch);
    git(&repo, &["switch", "-q", "-c", "refactor"]);
    moved(&repo, "src/pay.ts", "lib/pay.ts");
    git(&repo, &["switch", "-q", "main"]);
    write(&repo, "src/other.ts", "changed meanwhile\n");
    commit_all(&repo, "meanwhile");
    git(
        &repo,
        &["merge", "-q", "--no-ff", "-m", "merge", "refactor"],
    );
    let found = follow(&repo, "src/pay.ts").expect("found");
    assert_eq!(later_names(&found), ["lib/pay.ts"]);
}

#[test]
fn a_file_added_and_moved_on_main_is_followed_from_a_branch_that_never_had_it() {
    let scratch = Scratch::new("moved-before-the-merge");
    let repo = repository(&scratch);
    git(&repo, &["branch", "feature"]);
    write(&repo, "src/tax.ts", &TEXT.replace("one", "tax"));
    commit_all(&repo, "added");
    moved(&repo, "src/tax.ts", "lib/tax.ts");
    git(&repo, &["switch", "-q", "feature"]);
    write(&repo, "src/other.ts", "changed meanwhile\n");
    commit_all(&repo, "meanwhile");
    git(&repo, &["merge", "-q", "--no-ff", "-m", "merge", "main"]);
    let found = follow(&repo, "src/tax.ts").expect("found");
    assert_eq!(later_names(&found), ["lib/tax.ts"]);
}
