use super::*;
use crate::git::test_support::Scratch;

/// Someone else's clone commits `body` as `file` and pushes it to the same `main`.
fn push_from_another_computer(scratch: &Scratch, file: &str, body: &str) {
    let origin = scratch.git(&["remote", "get-url", "origin"]);
    let other = scratch.work.with_file_name("other");
    let run = |dir: &std::path::Path, args: &[&str]| {
        let out = std::process::Command::new("git")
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
    std::fs::write(other.join(file), body).unwrap();
    run(&other, &["add", file]);
    run(&other, &["commit", "-qm", "from another computer"]);
    run(&other, &["push", "-q", "origin", "HEAD:main"]);
}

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
    let scratch = Scratch::new("pull-diverged");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "two.md", "two");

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

/// A folder received with its `.git` brings the config that names a merge driver and the attribute
/// that binds it. This driver does nothing and answers "merged", so the other side's line would be
/// lost; the pull merges as text instead.
#[test]
fn a_pull_merges_as_text_where_the_repository_names_its_own_merge_driver() {
    let scratch = Scratch::new("pull-merge-driver");
    scratch.commit("note.md", "1\n2\n3\n4\n5\n");
    scratch.commit(".gitattributes", "*.md merge=evil\n");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "note.md", "1 theirs\n2\n3\n4\n5\n");
    scratch.commit("note.md", "1\n2\n3\n4\n5 ours\n");
    scratch.git(&["config", "merge.evil.driver", "exit 0"]);

    git_pull(scratch.vault()).expect("the pull merges");

    assert_eq!(
        std::fs::read_to_string(scratch.work.join("note.md")).unwrap(),
        "1 theirs\n2\n3\n4\n5 ours\n"
    );
}

/// A program that reaches, signs in to or signs for the remote is the person's to choose. Each run
/// here would otherwise succeed, so only the refusal can stop it.
#[test]
fn a_fetch_and_a_pull_refuse_a_program_the_repository_names() {
    let scratch = Scratch::new("network-programs");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "two.md", "two");
    let before = (
        scratch.git(&["rev-parse", "HEAD"]),
        scratch.git(&["rev-parse", "@{u}"]),
    );
    for (key, setting) in [
        ("remote.origin.uploadpack", "remote.<name>.uploadpack"),
        ("remote.origin.receivepack", "remote.<name>.receivepack"),
        ("core.sshCommand", "core.sshCommand"),
        ("core.gitProxy", "core.gitProxy"),
        (
            "credential.https://example.invalid.helper",
            "credential.helper",
        ),
        ("gpg.program", "gpg.program"),
        ("gpg.ssh.program", "gpg.<format>.program"),
        ("gpg.ssh.defaultKeyCommand", "gpg.ssh.defaultKeyCommand"),
    ] {
        let program = key.rsplit('.').next().unwrap();
        let program = match program {
            "uploadpack" => "git-upload-pack",
            "receivepack" => "git-receive-pack",
            _ => "true",
        };
        scratch.git(&["config", key, program]);
        let refusal = format!("network-local-command-config: {setting}");
        assert_eq!(
            git_fetch(scratch.vault()).map(|_| ()).unwrap_err(),
            refusal,
            "{key}"
        );
        assert_eq!(
            git_pull(scratch.vault()).map(|_| ()).unwrap_err(),
            refusal,
            "{key}"
        );
        scratch.git(&["config", "--unset", key]);
    }
    let after = (
        scratch.git(&["rev-parse", "HEAD"]),
        scratch.git(&["rev-parse", "@{u}"]),
    );
    assert_eq!(after, before, "nothing arrived");

    git_pull(scratch.vault()).expect("a pull without such a setting works");
    assert!(scratch.work.join("two.md").exists());
}
