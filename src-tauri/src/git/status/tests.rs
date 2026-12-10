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
fn status_names_each_commit_only_here_and_none_without_an_upstream() {
    let scratch = Scratch::new("status-range-hashes");
    let status = git_status(scratch.vault()).unwrap();
    assert!(status.ahead_hashes.is_none());
    let json = serde_json::to_value(&status).unwrap();
    for key in ["aheadHashes", "aheadWithoutMerges", "aheadInFolder"] {
        assert!(
            json.get(key).is_none(),
            "{key} is absent, not null, without an upstream"
        );
    }

    scratch.add_origin();
    scratch.commit("two.md", "two");
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let even = git_status(scratch.vault()).unwrap();
    assert_eq!(
        (even.ahead_hashes, even.ahead_ids_cut),
        (Some(Vec::new()), Some(false))
    );
    // The pushed tip leaves this branch: the upstream holds one commit this computer lacks.
    scratch.git(&["reset", "-q", "--hard", "HEAD~1"]);
    scratch.commit("three.md", "three");
    scratch.commit("four.md", "four");
    let newest = scratch.git(&["rev-parse", "HEAD"]);
    let older = scratch.git(&["rev-parse", "HEAD~1"]);

    let status = git_status(scratch.vault()).unwrap();
    assert_eq!((status.ahead, status.behind), (Some(2), Some(1)));
    assert_eq!(status.ahead_hashes, Some(vec![newest.clone(), older]));
    assert_eq!(status.ahead_ids_cut, Some(false));
    // At the repository's root nothing lies outside the folder, so no folder count is read.
    assert_eq!(
        (status.ahead_without_merges, status.ahead_in_folder),
        (None, None)
    );
    let json = serde_json::to_value(&status).unwrap();
    assert_eq!(json["aheadHashes"][0], newest.as_str());

    // Past the cap the ids stop at the newest ones and say so, while the count stays exact.
    let root = std::path::Path::new(&scratch.work);
    assert_eq!(
        range_hashes(root, AHEAD_RANGE, 1),
        Some((vec![newest], true))
    );
    assert_eq!(
        range_hashes(root, AHEAD_RANGE, 2).map(|(_, cut)| cut),
        Some(false)
    );
}

fn write(scratch: &Scratch, path: &str, body: &str) {
    let file = scratch.work.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, body).unwrap();
    scratch.git(&["add", path]);
    scratch.git(&["commit", "-qm", body]);
}

#[test]
fn status_counts_commits_only_here_in_the_folder_leaving_merges_out() {
    let scratch = Scratch::new("status-ahead-in-folder");
    write(&scratch, "vault/a.md", "init");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    // The upstream moves on in the folder from an older branch, then this branch merges it in.
    scratch.git(&["checkout", "-q", "-b", "side"]);
    for name in ["m3", "m4", "m5", "m6"] {
        write(&scratch, &format!("vault/{name}.md"), name);
    }
    scratch.git(&["push", "-q", "origin", "side:main"]);
    scratch.git(&["checkout", "-q", "main"]);
    write(&scratch, "vault/l.md", "local in folder");
    write(&scratch, "src/x.ts", "local outside");
    scratch.git(&["commit", "-q", "--allow-empty", "-m", "empty"]);
    scratch.git(&["fetch", "-q", "origin"]);
    scratch.git(&["merge", "-q", "--no-edit", "origin/main"]);

    let vault = scratch.work.join("vault").to_string_lossy().into_owned();
    let status = git_status(vault).unwrap();
    assert_eq!(
        status.ahead,
        Some(4),
        "the merge, the two files and the empty commit"
    );
    assert_eq!(status.ahead_without_merges, Some(3));
    assert_eq!(status.ahead_in_folder, Some(1));
}

#[test]
fn status_counts_a_merged_commit_in_the_folder_that_a_later_one_undid() {
    let scratch = Scratch::new("status-ahead-full-history");
    write(&scratch, "vault/a.md", "init");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.git(&["checkout", "-q", "-b", "side"]);
    write(&scratch, "vault/x.md", "add x");
    scratch.git(&["rm", "-q", "vault/x.md"]);
    scratch.git(&["commit", "-qm", "remove x"]);
    scratch.git(&["checkout", "-q", "main"]);
    write(&scratch, "src/t.ts", "outside");
    scratch.git(&["merge", "-q", "--no-ff", "--no-edit", "side"]);

    let vault = scratch.work.join("vault").to_string_lossy().into_owned();
    let status = git_status(vault).unwrap();
    assert_eq!(status.ahead_without_merges, Some(3));
    // Both side commits touched the folder, though the merge leaves it as it was.
    assert_eq!(status.ahead_in_folder, Some(2));
}

#[test]
fn status_claims_no_commits_only_here_on_a_detached_head_or_a_branch_with_no_commit() {
    let scratch = Scratch::new("status-ahead-unknown");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.commit("two.md", "two");

    scratch.git(&["checkout", "-q", "--detach"]);
    let status = git_status(scratch.vault()).unwrap();
    assert_eq!(
        (
            status.ahead_hashes,
            status.ahead_without_merges,
            status.ahead_in_folder
        ),
        (None, None, None)
    );

    // An orphan branch told to track main has an upstream but no commit to compare with it.
    scratch.git(&["checkout", "-q", "--orphan", "fresh"]);
    scratch.git(&["config", "branch.fresh.remote", "origin"]);
    scratch.git(&["config", "branch.fresh.merge", "refs/heads/main"]);
    let status = git_status(scratch.vault()).unwrap();
    assert_eq!(
        (
            status.ahead_hashes,
            status.ahead_without_merges,
            status.ahead_in_folder
        ),
        (None, None, None)
    );
}
