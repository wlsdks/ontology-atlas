use super::*;

#[test]
fn classify_git_error_detects_non_fast_forward() {
    let info = classify_git_error("! [rejected] main -> main (non-fast-forward)", "push");
    assert_eq!(info.code, "push-non-fast-forward");
    assert_eq!(info.guidance.as_deref(), Some("git pull"));
}

#[test]
fn classify_git_error_detects_hook_rejection() {
    let info = classify_git_error("pre-commit hook failed", "commit");
    assert_eq!(info.code, "pre-commit-hook");
}

#[test]
fn classify_git_error_commit_fallback() {
    let info = classify_git_error("something weird happened", "commit");
    assert_eq!(info.code, "commit-rejected");
}

#[test]
fn classify_git_error_names_a_pull_that_cannot_reconcile() {
    for raw in [
        "hint: You have divergent branches and need to specify how to reconcile them.",
        "fatal: Need to specify how to reconcile divergent branches.",
        "fatal: Not possible to fast-forward, aborting.",
    ] {
        let info = classify_git_error(raw, "pull");
        assert_eq!(info.code, "pull-diverged", "{raw}");
        assert_eq!(info.guidance.as_deref(), Some("git pull --no-rebase"));
    }
}

/// The class each text gets, in the order the tests run. A commit's text is its hooks' output,
/// so the pull and push classes never apply to it: the pre-commit framework prints "Check for
/// merge conflicts....Passed" on every run.
#[test]
fn the_class_order_is_pinned_and_a_commit_never_reads_as_a_pull() {
    let cases: [(&str, &str, &str); 17] = [
        (
            "Check for merge conflicts....Passed\nflake8....Failed\n- hook id: flake8",
            "commit",
            "pre-commit-hook",
        ),
        (
            "error: gpg failed to sign the data",
            "commit",
            "gpg-sign-failed",
        ),
        (
            "fatal: cannot do a partial commit during a merge.",
            "commit",
            "merge-in-progress",
        ),
        (
            "updates were rejected; conflict",
            "commit",
            "commit-rejected",
        ),
        (
            "! [rejected] main -> main (non-fast-forward)",
            "push",
            "push-non-fast-forward",
        ),
        (
            "hint: updates were rejected because a hook declined",
            "push",
            "push-non-fast-forward",
        ),
        (
            "fatal: Not possible to fast-forward, aborting.",
            "pull",
            "pull-diverged",
        ),
        (
            "CONFLICT (content): Merge conflict in a.md",
            "pull",
            "pull-conflict",
        ),
        (
            "error: Your local changes would be overwritten by merge",
            "pull",
            "local-changes",
        ),
        (
            "There is no tracking information for the current branch.",
            "pull",
            "no-upstream",
        ),
        ("fatal: repository not found", "fetch", "remote-unreachable"),
        ("fatal: Authentication failed", "push", "remote-auth"),
        (
            "git@host: Permission denied (publickey).\nfatal: Could not read from remote repository.",
            "push",
            "remote-auth",
        ),
        (
            "sign_and_send_pubkey: signing failed for ED25519 \"k\" from agent: agent refused operation\n\
             git@host: Permission denied (publickey).\n\
             fatal: Could not read from remote repository.",
            "push",
            "remote-auth",
        ),
        // The agent refused one key and another one opened the door.
        (
            "sign_and_send_pubkey: signing failed for ED25519 \"k\" from agent: agent refused operation\n\
             ERROR: Repository not found.\nfatal: Could not read from remote repository.",
            "pull",
            "remote-unreachable",
        ),
        // A pull's own merge commit, signed with the same kind of key.
        (
            "error: Couldn't sign message: agent refused operation?\nSigning /tmp/x failed: agent refused operation?\n\
             fatal: failed to write commit object\nerror: signing failed: agent refused operation?",
            "pull",
            "gpg-sign-failed",
        ),
        (
            "ssh: connect to host h port 22: Permission denied\n\
             fatal: Could not read from remote repository.",
            "push",
            "remote-unreachable",
        ),
    ];
    for (text, operation, code) in cases {
        assert_eq!(classify_git_error(text, operation).code, code, "{text}");
    }
}
