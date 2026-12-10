use super::*;
use crate::git::test_support::Scratch;
use std::fs;

#[test]
fn a_status_read_leaves_the_index_to_writers() {
    let scratch = Scratch::new("optional-locks");
    let later = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
    fs::File::options()
        .write(true)
        .open(scratch.work.join("one.md"))
        .unwrap()
        .set_modified(later)
        .unwrap();
    let index = scratch.work.join(".git").join("index");
    let before = fs::read(&index).unwrap();

    git_status(scratch.vault()).unwrap();

    assert_eq!(
        fs::read(&index).unwrap(),
        before,
        "a status read refreshed the index, so it held index.lock"
    );
}

#[test]
fn status_tells_no_remote_from_a_branch_never_sent_from_a_detached_head() {
    let scratch = Scratch::new("status");
    let status = git_status(scratch.vault()).unwrap();
    assert!(status.upstream.is_none());
    assert!(!status.has_origin);
    assert!(!status.detached);
    assert_eq!(status.branch.as_deref(), Some("main"));

    // `origin` exists but the branch was never pushed.
    scratch.add_origin();
    let status = git_status(scratch.vault()).unwrap();
    assert!(status.upstream.is_none());
    assert!(status.has_origin);
    assert!(!status.detached);

    let head = scratch.git(&["rev-parse", "--short", "HEAD"]);
    scratch.git(&["checkout", "-q", "--detach"]);
    let status = git_status(scratch.vault()).unwrap();
    assert!(status.detached);
    assert!(status.upstream.is_none());
    assert_eq!(status.head_short_hash.as_deref(), Some(head.as_str()));
}

#[test]
fn status_names_a_merge_git_stopped_in_the_middle_of() {
    let scratch = Scratch::new("status-merge");
    assert_eq!(git_status(scratch.vault()).unwrap().operation, None);

    scratch.git(&["checkout", "-q", "-b", "side"]);
    scratch.commit("one.md", "side");
    scratch.git(&["checkout", "-q", "main"]);
    scratch.commit("one.md", "main");
    // Both sides changed the same line: git stops with MERGE_HEAD written.
    let out = std::process::Command::new("git")
        .args(["merge", "-q", "side"])
        .current_dir(&scratch.work)
        .output()
        .unwrap();
    assert!(
        !out.status.success(),
        "the merge should stop on the conflict"
    );
    assert_eq!(
        git_status(scratch.vault()).unwrap().operation,
        Some("merge")
    );

    scratch.git(&["merge", "--abort"]);
    assert_eq!(git_status(scratch.vault()).unwrap().operation, None);
}

#[test]
fn status_names_each_commit_on_one_side_only_and_none_without_an_upstream() {
    let scratch = Scratch::new("status-range-hashes");
    let status = git_status(scratch.vault()).unwrap();
    assert!(status.ahead_hashes.is_none() && status.behind_hashes.is_none());
    let json = serde_json::to_value(&status).unwrap();
    assert!(
        json.get("aheadHashes").is_none(),
        "absent, not null, without an upstream"
    );

    scratch.add_origin();
    scratch.commit("two.md", "two");
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let pushed = scratch.git(&["rev-parse", "HEAD"]);
    // The pushed tip leaves this branch: the upstream holds one commit this computer lacks.
    scratch.git(&["reset", "-q", "--hard", "HEAD~1"]);
    scratch.commit("three.md", "three");
    scratch.commit("four.md", "four");
    let newest = scratch.git(&["rev-parse", "HEAD"]);
    let older = scratch.git(&["rev-parse", "HEAD~1"]);

    let status = git_status(scratch.vault()).unwrap();
    assert_eq!((status.ahead, status.behind), (Some(2), Some(1)));
    assert_eq!(status.ahead_hashes, Some(vec![newest.clone(), older]));
    assert_eq!(status.behind_hashes, Some(vec![pushed]));
    let json = serde_json::to_value(&status).unwrap();
    assert_eq!(json["aheadHashes"][0], newest.as_str());

    // Past the cap the ids stop at the newest ones while the count stays exact.
    let root = std::path::Path::new(&scratch.work);
    assert_eq!(
        range_hashes_capped(root, "@{upstream}..HEAD", 1),
        Some(vec![newest])
    );
    assert_eq!(status.ahead, Some(2));
}
