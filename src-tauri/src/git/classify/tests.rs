use super::*;

#[test]
fn classify_git_error_detects_non_fast_forward() {
    let info = classify_git_error("! [rejected] main -> main (non-fast-forward)", "push");
    assert_eq!(info.code, "push-non-fast-forward");
    assert!(info.guidance.as_deref() == Some("git pull"));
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
