//! Where a file went, in a real repository.

#![expect(
    clippy::disallowed_methods,
    reason = "these tests make the folders a moved file goes to"
)]

mod support;

use hardened_git::{CommitId, RepoPath, Repository};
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
    let ended_by = git(
        repo,
        &["log", "-1", "--no-renames", "--format=%H", "--", path],
    );
    let path = RepoPath::new(path).expect("path");
    let gone = [(path.clone(), CommitId::new(&ended_by).expect("commit"))];
    let repository = Repository::at(repo);
    let head = repository.head().expect("read").expect("a commit");
    let mut found: HashMap<_, _> =
        follow_moves(&repository, &head, &gone, DATING_WINDOW_COMMITS).expect("followed");
    found.remove(&path)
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
    assert_eq!(found.now.as_str(), "core/money/pay.ts");
    assert_eq!(found.dated.commit.as_str(), last_move);

    write(&repo, "core/money/pay.ts", &TEXT.replace("one", "zero"));
    let edited = commit_all(&repo, "edited there");
    let found = follow(&repo, "src/pay.ts").expect("found");
    assert_eq!(found.dated.commit.as_str(), edited);
}

#[test]
fn a_deleted_file_went_nowhere_and_one_moved_then_deleted_keeps_the_name_it_ended_with() {
    let scratch = Scratch::new("moved-deleted");
    let repo = repository(&scratch);
    git(&repo, &["rm", "-q", "src/other.ts"]);
    commit_all(&repo, "deleted");
    assert_eq!(follow(&repo, "src/other.ts"), None);

    moved(&repo, "src/pay.ts", "lib/pay.ts");
    git(&repo, &["rm", "-q", "lib/pay.ts"]);
    let deleted = commit_all(&repo, "deleted there");
    let found = follow(&repo, "src/pay.ts").expect("found");
    assert_eq!(
        (found.now.as_str(), found.dated.commit.as_str()),
        ("lib/pay.ts", deleted.as_str()),
        "the caller sees that nothing is there"
    );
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
    assert_eq!(found.now.as_str(), "lib/pay.ts");
}
