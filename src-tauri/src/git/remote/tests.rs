use super::*;

#[test]
fn validate_remote_url_accepts_the_four_real_shapes() {
    for url in [
        "git@github.com:me/repo.git",
        "https://github.com/me/repo.git",
        "ssh://git@host/me/repo.git",
        "/Users/me/backup/repo.git",
        "D:\\backup\\repo.git",
        "D:/backup/repo.git",
    ] {
        assert_eq!(
            validate_remote_url(url).unwrap(),
            url,
            "should accept {url}"
        );
    }
    assert_eq!(
        validate_remote_url("  git@github.com:me/repo.git \n").unwrap(),
        "git@github.com:me/repo.git"
    );
}

#[test]
fn validate_remote_url_rejects_non_addresses() {
    for bad in [
        "",
        "   ",
        "--upload-pack=evil",
        "git@host:a b",
        "저장소주소",
        "D:",
        "1:\\backup",
    ] {
        assert!(validate_remote_url(bad).is_err(), "should reject {bad:?}");
    }
}

#[test]
fn a_pull_with_commits_on_both_sides_merges_instead_of_failing() {
    use crate::git::test_support::Scratch;
    use std::process::Command;

    let scratch = Scratch::new("pull-diverged");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let origin = scratch.git(&["remote", "get-url", "origin"]);

    // Someone else pushes a commit ...
    let other = scratch.work.with_file_name("other");
    let run = |dir: &std::path::Path, args: &[&str]| {
        let out = Command::new("git")
            .args(args)
            .current_dir(dir)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    run(
        scratch.work.parent().unwrap(),
        &["clone", "-q", "--branch", "main", &origin, "other"],
    );
    run(&other, &["config", "user.email", "test@example.invalid"]);
    run(&other, &["config", "user.name", "atlas test"]);
    run(&other, &["config", "commit.gpgsign", "false"]);
    std::fs::write(other.join("two.md"), "two").unwrap();
    run(&other, &["add", "two.md"]);
    run(&other, &["commit", "-qm", "two"]);
    run(&other, &["push", "-q", "origin", "HEAD:main"]);

    // ... while this computer commits its own: the branch has diverged.
    scratch.commit("three.md", "three");
    scratch.git(&["fetch", "-q"]);
    assert_eq!(
        scratch.git(&["rev-list", "--left-right", "--count", "HEAD...@{u}"]),
        "1\t1"
    );

    git_pull(scratch.vault()).expect("a diverged pull merges");
    let parents = scratch.git(&["rev-list", "--parents", "-n", "1", "HEAD"]);
    assert_eq!(
        parents.split_whitespace().count(),
        3,
        "HEAD is a merge: {parents}"
    );
    assert!(scratch.work.join("two.md").exists());
    assert!(scratch.work.join("three.md").exists());
}
