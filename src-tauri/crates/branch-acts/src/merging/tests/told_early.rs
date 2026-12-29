//! What the page asks for while a branch is dragged, and again after a restart.

use super::super::counting::{LeftFrom, MergeCounts, counts};
use super::super::undoing::{LastMerge, MergeToUndo, last_merge};
use super::*;
use crate::refusal::UnfinishedAct;

fn counted(repo: &Planted, from: &MergeFrom) -> MergeCounts {
    let before = repo.everything();
    let counted = counts(&repo.vault(), from).unwrap();
    assert_eq!(repo.everything(), before);
    counted
}

fn last(repo: &Planted) -> Option<MergeToUndo> {
    let before = repo.everything();
    let LastMerge { merge } = last_merge(repo.vault()).unwrap();
    assert_eq!(repo.everything(), before);
    merge
}

/// The number is the one the sidebar and Push count, merges among the commits.
#[test]
fn the_counts_are_gits_own() {
    let repo = two_sides("count");
    repo.git(&["switch", "-q", "-c", "옆", FEATURE]);
    repo.commit(&[("옆.md", "side\n")]);
    repo.git(&["switch", "-q", FEATURE]);
    repo.git(&["merge", "-q", "--no-ff", "--no-edit", "옆"]);
    repo.git(&["switch", "-q", "main"]);
    let counted = counted(&repo, &local(FEATURE));
    let range = format!("main..{FEATURE}");
    assert_eq!(repo.git(&["rev-list", "--count", &range]), "3");
    assert_eq!(counted.commits, Some(Count::of(3)));
    assert_eq!(counted.here, repo.here());
    assert_eq!(counted.against, None);
    let looked = looked(&repo, &local(FEATURE));
    assert_eq!(looked.commits, counted.commits);
    assert_eq!(looked.commit, counted.commit);
}

#[test]
fn what_stands_against_any_merge_is_told_with_the_counts() {
    let repo = clash("count-against");
    let _ = run_in(&repo.work, &["merge", "-q", FEATURE]);
    let operation = UnfinishedAct::Merge;
    let unfinished = BranchRefusal::Unfinished { operation };
    assert_eq!(counted(&repo, &local(FEATURE)).against, Some(unfinished));
    repo.git(&["merge", "--abort"]);

    repo.git(&["branch", "안에", "HEAD~1"]);
    let inside = counted(&repo, &local("안에"));
    let branch = "안에".to_string();
    assert_eq!(inside.against, Some(BranchRefusal::AlreadyIn { branch }));
    assert_eq!(inside.commits, Some(Count::of(0)));
}

#[test]
fn where_a_branch_was_made_is_told_only_where_git_noted_it() {
    let repo = two_sides("left-from");
    let left = |from: &MergeFrom| counted(&repo, from).left_from;
    repo.git(&["switch", "-q", "-c", "가지"]);
    repo.git(&[
        "switch",
        "-q",
        "-c",
        "가지의 가지".replace(' ', "-").as_str(),
    ]);
    repo.git(&["switch", "-q", "main"]);
    assert_eq!(left(&local("가지")), LeftFrom::Here);
    assert_eq!(left(&local("가지의-가지")), LeftFrom::Elsewhere);
    repo.git(&["branch", "이름으로", "main"]);
    assert_eq!(left(&local("이름으로")), LeftFrom::Here);
    // The checked-out one left from it.
    repo.git(&["switch", "-q", "가지"]);
    assert_eq!(left(&local("main")), LeftFrom::Elsewhere);

    // A commit alone names no branch, and of a remote's nothing is noted here.
    let commit = repo.head();
    repo.git(&["branch", "커밋에서", &commit]);
    assert_eq!(left(&local("커밋에서")), LeftFrom::NotKnown);
    repo.git(&["update-ref", REMOTE, FEATURE]);
    assert_eq!(left(&of_origin(FEATURE)), LeftFrom::NotKnown);
}

#[test]
fn the_last_merge_is_read_again_from_gits_own_log() {
    let repo = two_sides("last-merge");
    assert_eq!(last(&repo), None);
    let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    let mut told = MergeToUndo {
        branch: "main".into(),
        before: undo.before.clone(),
        commit: undo.commit,
        against: None,
    };
    assert_eq!(last(&repo), Some(told));

    repo.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
    let on = "origin/main".to_string();
    told = last(&repo).unwrap();
    assert_eq!(told.against, Some(BranchRefusal::KnownOnRemote { on }));

    repo.commit(&[("c.md", "c\n")]);
    assert_eq!(last(&repo), None);
}

/// As Atlas pulls: the merge of a commit, with the words Git gives one that was fetched.
#[test]
fn a_pull_is_no_merge_to_take_back() {
    let repo = two_sides("last-pull");
    let commit = repo.git(&["rev-parse", FEATURE]);
    repo.git(&["update-ref", "refs/remotes/origin/main", &commit]);
    repo.git(&["config", "remote.origin.url", "../elsewhere"]);
    repo.git(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/origin/*",
    ]);
    repo.git(&["branch", "-q", "--set-upstream-to=origin/main"]);
    let before = repo.head();
    let fetched = "Merge branch 'main' of ../elsewhere";
    repo.git(&["merge", "-q", "-m", fetched, &commit]);
    assert_eq!(last(&repo), None);

    // One that only moves on.
    repo.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
    let pulled = repo.head();
    repo.git(&["reset", "-q", "--hard", &before]);
    repo.git(&["merge", "-q", "--ff-only", &pulled]);
    assert_eq!(last(&repo), None);
}

/// Measured by hand, on the branches of a repository that is there already:
/// `ATLAS_REPOSITORY=<folder> cargo test -p branch-acts how_long_a_look -- --ignored --nocapture`.
#[cfg(unix)]
#[test]
#[ignore = "it measures"]
fn how_long_a_look_takes() {
    let repo = Planted::at(std::env::var("ATLAS_REPOSITORY").unwrap().into());
    let ask = ["for-each-ref", "--no-merged", "HEAD", "--count=15"];
    let format = [
        "--sort=-committerdate",
        "--format=%(refname:short)",
        "refs/heads",
    ];
    let mut took = Vec::new();
    for branch in repo.git(&[&ask[..], &format].concat()).lines() {
        let begun = std::time::Instant::now();
        look(&repo.vault(), &local(branch)).unwrap();
        let looked = begun.elapsed();
        counts(&repo.vault(), &local(branch)).unwrap();
        took.push((looked, begun.elapsed().saturating_sub(looked)));
    }
    took.sort_unstable();
    eprintln!("a look and its quick counts, shortest look first: {took:?}");
}
