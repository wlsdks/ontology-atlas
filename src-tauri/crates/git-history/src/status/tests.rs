use super::*;
use shown_changes::test_support::Scratch;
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

/// The filter answers with other text, so a status that ran it would report a change.
#[test]
fn a_status_runs_no_filter_a_submodule_names_nor_one_named_since_the_last_status() {
    let scratch = Scratch::new("submodule-filter");
    scratch.commit(".gitattributes", "*.md filter=evil\n");
    let nested = scratch.work.join("nested");
    fs::create_dir(&nested).unwrap();
    let git_in_nested = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(&nested)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}");
    };
    test_git_settings::repository(&nested, &test_git_settings::TESTER);
    fs::write(nested.join(".gitattributes"), "*.md filter=evil\n").unwrap();
    fs::write(nested.join("note.md"), "note\n").unwrap();
    git_in_nested(&["add", "."]);
    git_in_nested(&["commit", "-qm", "note"]);
    scratch.git(&["add", "nested"]);
    scratch.git(&["commit", "-qm", "record"]);

    let hour_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    let set_time = |file: std::path::PathBuf, time| {
        fs::File::options()
            .append(true)
            .open(file)
            .unwrap()
            .set_modified(time)
            .unwrap();
    };
    for repository in [&scratch.work, &nested] {
        set_time(repository.join(".git/config"), hour_ago);
        set_time(repository.join(".git/index"), hour_ago);
    }
    let changed = || git_status(scratch.vault()).unwrap().changed_count;
    assert_eq!(changed(), 0, "nothing names the filter yet");

    git_in_nested(&["config", "filter.evil.clean", "echo planted"]);
    // Git compares whole seconds, and on Windows no other time, so the touched time must be one no
    // file here was written at: `now` may be the second the file was added in.
    let touched = hour_ago + std::time::Duration::from_mins(30);
    set_time(nested.join("note.md"), touched);
    assert_ne!(scratch.git(&["status", "--porcelain"]), "", "precondition");
    assert_eq!(changed(), 0, "the submodule's filter ran");

    scratch.git(&["config", "filter.evil.clean", "echo planted"]);
    set_time(scratch.work.join("one.md"), touched);
    assert!(scratch.git(&["status", "--porcelain"]).contains("one.md"));
    assert_eq!(changed(), 0, "the repository's filter ran");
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
fn status_tells_the_address_of_origin_without_what_signs_in() {
    let scratch = Scratch::new("status-address");
    let told = || {
        let status = serde_json::to_value(git_status(scratch.vault()).unwrap()).unwrap();
        (
            status["originAddress"].as_str().map(String::from),
            status["originHidesSignIn"] == true,
        )
    };
    assert_eq!(told(), (None, false));
    let url = "https://dana:madeup@host.example/shop.git";
    scratch.git(&["remote", "add", "origin", url]);
    assert_eq!(told(), (Some("https://host.example/shop.git".into()), true));
    // One press could not change both, wherever the other one is set.
    scratch.git(&["config", "remote.origin.pushurl", "/elsewhere.git"]);
    assert_eq!(told(), (None, false));
    scratch.git(&["config", "--unset", "remote.origin.pushurl"]);
    scratch.git(&["config", "extensions.worktreeConfig", "true"]);
    let of_the_worktree = ["config", "--worktree", "remote.origin.pushurl", "/x.git"];
    scratch.git(&of_the_worktree);
    assert_eq!(told(), (None, false));
    scratch.git(&["config", "--worktree", "--unset", "remote.origin.pushurl"]);
    // There is one, and nobody can tell where its password ends.
    let mistyped = "https:/dana:madeup@host.example/shop.git";
    scratch.git(&["remote", "set-url", "origin", mistyped]);
    assert_eq!(told(), (None, true));
}

/// Each of these would otherwise be shown as an answer: no branch to follow, nothing to push or pull,
/// no remote, no merge left open.
#[cfg(unix)]
#[test]
fn a_status_git_never_finishes_answering_is_an_error_and_not_an_empty_answer() {
    let scratch = Scratch::new("status-unanswered");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    // What Atlas reads off a branch's own file it does not ask of Git.
    scratch.git(&["pack-refs", "--all"]);
    let programs = scratch.work.join(".git/stand-ins");
    std::fs::create_dir_all(&programs).unwrap();
    for argument in [
        // First, as its answer is kept once Git gave it.
        "--absolute-git-dir",
        "for-each-ref",
        "get-url",
        "symbolic-ref",
    ] {
        test_git_settings::git_that_never_finishes(&programs, argument);
        let _installed =
            git_calls::test_git::stand_in::install(&programs, std::time::Duration::from_secs(2));
        let error = git_status(scratch.vault()).map(|_| ()).unwrap_err();
        assert!(
            error.starts_with("git-read-timeout:"),
            "{argument}: {error}"
        );
    }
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
fn status_names_every_other_act_git_stops_in() {
    let scratch = Scratch::new("status-stopped");
    scratch.git(&["checkout", "-q", "-b", "side"]);
    scratch.commit("one.md", "side");
    let mailed = scratch.git(&["format-patch", "-1", "--output-directory", ".git/mailed"]);
    scratch.git(&["checkout", "-q", "main"]);
    scratch.commit("one.md", "main");
    scratch.commit("one.md", "main again");

    let acts: [(&str, &[&str], &[&str]); 5] = [
        (
            "cherry-pick",
            &["cherry-pick", "side"],
            &["cherry-pick", "--abort"],
        ),
        (
            "revert",
            &["revert", "--no-edit", "HEAD~1"],
            &["revert", "--abort"],
        ),
        ("rebase", &["rebase", "side"], &["rebase", "--abort"]),
        ("patches", &["am", "-3", &mailed], &["am", "--abort"]),
        ("bisect", &["bisect", "start"], &["bisect", "reset"]),
    ];
    for (name, stop, end) in acts {
        // Every act but the bisect stops on the conflict, which Git answers with a failure.
        std::process::Command::new("git")
            .args(stop)
            .current_dir(&scratch.work)
            .output()
            .unwrap();
        assert_eq!(
            git_status(scratch.vault()).unwrap().operation,
            Some(name),
            "git {}",
            stop.join(" ")
        );
        scratch.git(end);
        assert_eq!(git_status(scratch.vault()).unwrap().operation, None);
    }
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
    assert_eq!((&status.branch, status.detached), (&None, false));
    assert_eq!(status.upstream.as_deref(), Some("origin/main"));
    assert_eq!(
        (
            status.ahead_hashes,
            status.ahead_without_merges,
            status.ahead_in_folder
        ),
        (None, None, None)
    );
}

/// Git quotes a staged name holding a space or a tab in its line-based status, which then no
/// longer started with the vault's folder and was warned about as staged outside it.
#[test]
fn a_staged_name_with_a_space_inside_the_vault_is_not_warned_about() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let scratch = Scratch::new("staged-space-inside");
    fs::create_dir_all(scratch.work.join("docs")).unwrap();
    scratch.commit("docs/base.md", "base");
    // Windows refuses a tab in a file name.
    let names: &[&str] = if cfg!(windows) {
        &["docs/a b.md", "docs/c d.md"]
    } else {
        &["docs/a b.md", "docs/tab\there.md"]
    };
    for name in names {
        fs::write(scratch.work.join(name), "x").unwrap();
        scratch.git(&["add", name]);
    }
    fs::write(scratch.work.join("out side.md"), "x").unwrap();
    scratch.git(&["add", "out side.md"]);

    let status = git_status(scratch.work.join("docs").to_string_lossy().into_owned()).unwrap();

    assert_eq!(status.staged_outside_vault, vec!["out side.md".to_string()]);
    assert_eq!(status.changed_count, 2);
}

#[test]
fn a_branch_without_a_commit_is_not_given_the_commit_of_one_below_its_name() {
    let scratch = Scratch::new("branch-below-a-name");
    scratch.git(&["branch", "feat/x"]);
    scratch.git(&["symbolic-ref", "HEAD", "refs/heads/feat"]);
    let status = git_status(scratch.vault()).unwrap();
    assert_eq!((status.branch, status.head_hash), (None, None));
}

/// A Mac's disk ignores case, so Git checks the branch out and keeps the spelling that was asked for.
#[cfg(target_os = "macos")]
#[test]
fn a_branch_checked_out_in_other_letters_keeps_its_name() {
    let scratch = Scratch::new("branch-in-other-letters");
    scratch.git(&["branch", "topic"]);
    scratch.git(&["checkout", "-q", "Topic"]);
    let status = git_status(scratch.vault()).unwrap();
    assert_eq!(status.branch.as_deref(), Some("Topic"));
    assert!(status.head_hash.is_some());
}
