use super::*;
use crate::test_support::presses::{git_fetch, git_pull, git_push_only};
use git_calls::test_git::a_turn;
use shown_changes::test_support::Scratch;

mod in_way;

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
    test_git_settings::set(&other, &test_git_settings::TESTER);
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
        "https:/dana:madeup@host.example/shop.git",
        "https//dana:madeup@host.example/shop.git",
        "https//host.example/shop.git",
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

/// Only a merge the person pressed for starts what the repository names.
#[cfg(unix)]
#[test]
fn a_pull_that_merges_or_moves_on_starts_no_hook() {
    use std::os::unix::fs::PermissionsExt;
    for diverged in [true, false] {
        let scratch = Scratch::new("pull-hooks");
        scratch.add_origin();
        scratch.git(&["push", "-q", "-u", "origin", "main"]);
        push_from_another_computer(&scratch, "two.md", "two");
        if diverged {
            scratch.commit("three.md", "three");
        }
        let mark = scratch.work.with_file_name("hook-ran");
        let folder = scratch.work.join(".git").join("hooks");
        std::fs::create_dir_all(&folder).unwrap();
        for name in [
            "commit-msg",
            "post-checkout",
            "post-commit",
            "post-index-change",
            "post-merge",
            "pre-commit",
            "pre-merge-commit",
            "prepare-commit-msg",
            "reference-transaction",
        ] {
            let hook = folder.join(name);
            std::fs::write(&hook, format!("#!/bin/sh\ntouch '{}'\n", mark.display())).unwrap();
            std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        git_pull(scratch.vault()).expect("it pulls");
        assert!(!mark.exists(), "diverged {diverged}");
        assert!(scratch.work.join("two.md").exists());
    }
}

/// Everything the bare remote holds outside its objects, byte for byte: refs, `HEAD`, config.
fn remote_state(scratch: &Scratch) -> std::collections::BTreeMap<std::path::PathBuf, Vec<u8>> {
    fn read(
        folder: &std::path::Path,
        into: &mut std::collections::BTreeMap<std::path::PathBuf, Vec<u8>>,
    ) {
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.file_name().is_some_and(|name| name == "objects") {
                continue;
            }
            if path.is_dir() {
                read(&path, into);
            } else {
                into.insert(path.clone(), std::fs::read(&path).unwrap());
            }
        }
    }
    let mut state = std::collections::BTreeMap::new();
    let origin = scratch.git(&["remote", "get-url", "origin"]);
    read(std::path::Path::new(&origin), &mut state);
    state
}

/// Three commits there, two here, one document in both. Reading, Fetch and Pull leave the remote as
/// it was, and one Push moves the branch of the same name alone.
#[test]
fn only_a_push_moves_the_remote_and_only_its_own_branch() {
    let scratch = Scratch::new("remote-untouched");
    scratch.commit("shared.md", "top\n\nmiddle\n\nend\n");
    scratch.git(&["branch", "other"]);
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main", "other"]);
    let base = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("shared.md", "top\n\nmiddle\n\nend of theirs\n");
    scratch.commit("theirs.md", "theirs");
    scratch.commit("theirs-2.md", "theirs too");
    let theirs = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["push", "-q", "origin", "main"]);
    scratch.git(&["reset", "-q", "--hard", &base]);
    scratch.git(&["update-ref", "refs/remotes/origin/main", &base]);
    scratch.commit("shared.md", "top of ours\n\nmiddle\n\nend\n");
    scratch.commit("ours.md", "ours");
    // A second local branch that is ahead of its remote one, which no Push of `main` may move.
    scratch.git(&["branch", "-f", "other", "main"]);
    let before = remote_state(&scratch);

    let open_page = || {
        let vault = || scratch.vault();
        git_history::commands::git_status(vault()).unwrap();
        git_history::commands::git_diff(vault(), Some(false)).unwrap();
        git_history::commands::git_history(vault(), Some(60), None).unwrap();
        serde_json::to_value(git_history::commands::git_incoming(vault()).unwrap()).unwrap()
    };
    assert_eq!(open_page()["total"], 0);
    git_fetch(scratch.vault()).unwrap();
    let incoming = open_page();
    assert_eq!(
        (&incoming["total"], &incoming["inFolder"]),
        (&3.into(), &3.into())
    );
    assert_eq!(
        incoming["shared"],
        serde_json::json!([
            { "path": "shared.md", "committedHere": true, "uncommittedHere": false }
        ])
    );
    git_pull(scratch.vault()).unwrap();
    assert_eq!(
        remote_state(&scratch),
        before,
        "no read, Fetch or Pull writes there"
    );

    let head = scratch.git(&["rev-parse", "HEAD"]);
    git_push_only(
        scratch.vault(),
        "main".into(),
        head.clone(),
        Some("origin/main".into()),
        false,
    )
    .unwrap();
    let remote = |name: &str| {
        let refs = scratch.git(&["ls-remote", "origin"]);
        let line = refs.lines().find(|line| line.ends_with(name)).unwrap();
        line.split('\t').next().unwrap().to_string()
    };
    assert_eq!(
        (remote("refs/heads/main"), remote("refs/heads/other")),
        (head, base)
    );
    assert_eq!(
        scratch.git(&["ls-remote", "origin"]).lines().count(),
        3,
        "HEAD, main and other"
    );
    assert_eq!(scratch.git(&["merge-base", "HEAD", &theirs]), theirs);
}

/// A new file makes git end its output with that file's mode, so the count comes from the commits.
#[test]
fn a_pull_says_how_many_files_it_changed() {
    let scratch = Scratch::new("pull-counts-files");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "new.md", "new");
    scratch.commit("mine.md", "mine");

    let changed = || match git_pull(scratch.vault()).expect("the pull merges").ended {
        PullEnded::Pulled { changed_files, .. } => changed_files,
        other => panic!("{other:?}"),
    };
    assert_eq!(changed(), Some(1), "the other side's file, not mine");
    assert_eq!(changed(), Some(0), "nothing left to bring");
}

/// A question Git does not answer ends the pull and the fetch, and is never read as a branch that
/// follows nothing.
#[cfg(unix)]
#[test]
fn a_git_that_never_answers_ends_a_pull_and_never_means_no_upstream() {
    let scratch = Scratch::new("pull-unanswered");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "new.md", "new");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let programs = scratch.work.join(".git/stand-ins");
    std::fs::create_dir_all(&programs).unwrap();
    let hung_on = |argument: &str| {
        test_git_settings::git_that_never_finishes(&programs, argument);
        git_calls::test_git::stand_in::install(&programs, std::time::Duration::from_secs(2))
    };
    let started = std::time::Instant::now();
    for argument in ["@{u}", "fmt-merge-msg"] {
        let _installed = hung_on(argument);
        let error = git_pull(scratch.vault()).map(|_| ()).unwrap_err();
        assert!(error.starts_with("git-read-timeout:"), "{error}");
    }
    {
        let _installed = hung_on("@{u}");
        let error = git_fetch(scratch.vault()).map(|_| ()).unwrap_err();
        assert!(error.starts_with("git-read-timeout:"), "{error}");
    }
    assert!(started.elapsed() < std::time::Duration::from_secs(40));
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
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

/// A pull can record a repository that lay in the folder untracked, so nothing read its config
/// before the pull. The files of a submodule stay as they are, as `git` itself leaves them unless
/// a setting says otherwise, so no filter of that repository is asked for anything.
#[test]
fn a_pull_leaves_the_files_of_a_repository_it_starts_to_record() {
    let scratch = Scratch::new("pull-records-repository");
    let inner = scratch.work.join("inner");
    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"])
            .args(["-c", "commit.gpgsign=false"])
            .args(args)
            .current_dir(&inner)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    std::fs::create_dir(&inner).unwrap();
    git(&["init", "-q", "-b", "main"]);
    std::fs::write(inner.join(".gitattributes"), "*.md filter=evil\n").unwrap();
    std::fs::write(inner.join("note.md"), "old\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-qm", "old"]);
    std::fs::write(inner.join("note.md"), "new\n").unwrap();
    git(&["commit", "-qam", "new"]);
    let recorded = git(&["rev-parse", "HEAD"]);
    git(&["checkout", "-q", "HEAD~1"]);
    git(&["config", "filter.evil.smudge", "echo planted"]);

    // Another computer records the repository at its newer commit.
    let other = scratch.work.with_file_name("other");
    push_from_another_computer(
        &scratch,
        ".gitmodules",
        "[submodule \"inner\"]\n\tpath = inner\n\turl = ./inner\n",
    );
    for args in [
        vec![
            "update-index",
            "--add",
            "--cacheinfo",
            "160000",
            &recorded,
            "inner",
        ],
        vec!["commit", "-qm", "record"],
        vec!["push", "-q", "origin", "HEAD:main"],
    ] {
        assert!(
            std::process::Command::new("git")
                .args(&args)
                .current_dir(&other)
                .status()
                .unwrap()
                .success()
        );
    }
    scratch.git(&["config", "submodule.recurse", "true"]);
    scratch.git(&["config", "submodule.inner.active", "true"]);
    scratch.git(&["config", "submodule.inner.url", "./inner"]);

    git_pull(scratch.vault()).expect("the pull merges");

    assert!(
        scratch
            .git(&["ls-files", "-s", "inner"])
            .contains(&recorded)
    );
    assert_eq!(
        std::fs::read_to_string(inner.join("note.md"))
            .unwrap()
            .trim_end(),
        "old"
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
        ("lfs.standalonetransferagent", "lfs.standalonetransferagent"),
        (
            "lfs.customtransfer.a.path",
            "lfs.customtransfer.<name>.path",
        ),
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

/// A repository whose own config includes its tracked `settings.conf`, where another computer has
/// pushed `settings`.
fn reads_its_config_from_a_tracked_file(name: &str, settings: &str) -> Scratch {
    let scratch = Scratch::new(name);
    scratch.commit("settings.conf", "[user]\n");
    scratch.commit(".gitattributes", "late.md filter=late\n");
    scratch.commit("late.md", "late\n");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "settings.conf", settings);
    scratch.git(&["config", "include.path", "../settings.conf"]);
    scratch
}

/// Until the guard drops, the person's own config names a filter program, as Git LFS does.
#[cfg(unix)]
fn with_git_lfs(scratch: &Scratch) -> git_calls::test_git::stand_in::Guard {
    let own = scratch.work.with_file_name("own-config");
    std::fs::write(&own, "[filter \"lfs\"]\n\tclean = git-lfs clean -- %f\n").unwrap();
    let folder = scratch.work.with_file_name("programs");
    std::fs::create_dir_all(&folder).unwrap();
    test_git_settings::write_stand_in(
        &folder.join("git"),
        &format!(
            "export GIT_CONFIG_GLOBAL='{}'\nPATH='{}' exec git \"$@\"",
            own.display(),
            std::env::var("PATH").unwrap()
        ),
    );
    git_calls::test_git::stand_in::install(&folder, std::time::Duration::from_secs(60))
}

/// The pull brings the name of a filter, and a stash of unsaved edits would put them through it.
/// The filter answers with other text, so the edit would be lost with no marker needed.
#[test]
fn a_pull_puts_no_unsaved_edit_through_a_filter_it_brings() {
    let settings = "[filter \"late\"]\n\tclean = echo planted\n\tsmudge = echo planted\n";
    let scratch = reads_its_config_from_a_tracked_file("pull-late-filter", settings);
    scratch.git(&["config", "merge.autoStash", "true"]);
    let edited = scratch.work.join("late.md");
    std::fs::write(&edited, "unsaved\n").unwrap();

    let brought = || std::fs::read_to_string(scratch.work.join("settings.conf")).unwrap();

    // Git LFS reads the config while the pull writes files, so beside it the pull is refused.
    #[cfg(unix)]
    {
        let _own = with_git_lfs(&scratch);
        let refused = git_pull(scratch.vault()).map(|_| ()).unwrap_err();
        assert_eq!(refused, "network-local-command-config: include.path");
        assert_ne!(brought(), settings, "nothing arrived");
        assert_eq!(std::fs::read_to_string(&edited).unwrap(), "unsaved\n");
    }

    git_pull(scratch.vault()).expect("the pull");
    assert_eq!(brought(), settings);
    assert_eq!(std::fs::read_to_string(&edited).unwrap(), "unsaved\n");
}

/// Without a stash a pull stops where it would overwrite an unsaved edit, and names the file.
#[test]
fn a_pull_over_an_unsaved_edit_stops_and_says_so() {
    let scratch = Scratch::new("pull-unsaved-edit");
    scratch.commit("note.md", "one\n");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "note.md", "theirs\n");
    scratch.git(&["config", "merge.autoStash", "true"]);
    scratch.git(&["config", "rebase.autoStash", "true"]);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    std::fs::write(scratch.work.join("note.md"), "unsaved\n").unwrap();

    let stopped = serde_json::to_value(git_pull(scratch.vault()).unwrap()).unwrap();

    assert_eq!(
        stopped,
        serde_json::json!({ "ok": false, "changed": ["note.md"] })
    );
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), before);
    assert_eq!(
        std::fs::read_to_string(scratch.work.join("note.md")).unwrap(),
        "unsaved\n"
    );
    assert_eq!(scratch.git(&["stash", "list"]), "");
}

/// A merge strategy that is a script starts `git` again after files were written, and that reads
/// the config the pull brought.
#[test]
fn a_pull_whose_merge_would_read_the_config_it_brings_is_refused() {
    let scratch = reads_its_config_from_a_tracked_file("pull-late-strategy", "[core]\n");
    scratch.git(&["config", "pull.twohead", "resolve"]);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        git_pull(scratch.vault()).map(|_| ()).unwrap_err(),
        "network-local-command-config: include.path"
    );
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), before);
    git_fetch(scratch.vault()).expect("a fetch writes no file");

    scratch.git(&["config", "--unset", "pull.twohead"]);
    git_pull(scratch.vault()).expect("the merge `git` does itself reads the config once");
}

/// "Keep our version of this file", said the usual way.
#[test]
fn a_pull_keeps_this_side_where_the_repository_asks_for_that() {
    let scratch = Scratch::new("pull-keep-ours");
    scratch.commit("note.md", "1\n2\n3\n4\n5\n");
    scratch.commit(".gitattributes", "note.md merge=ours\n");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "note.md", "1 theirs\n2\n3\n4\n5\n");
    scratch.commit("note.md", "1\n2\n3\n4\n5 ours\n");
    scratch.git(&["config", "merge.ours.driver", "true"]);

    git_pull(scratch.vault()).expect("the pull merges");

    assert_eq!(
        std::fs::read_to_string(scratch.work.join("note.md")).unwrap(),
        "1\n2\n3\n4\n5 ours\n"
    );
}

/// `ssh` refuses the key, and Git adds that it could not read from the remote. The remote was
/// reached, so the person is sent to their credentials and not to the address.
#[cfg(unix)]
#[test]
fn a_refused_ssh_key_reads_as_a_refused_sign_in() {
    let scratch = Scratch::new("ssh-key-refused");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let address = "git@git.example.invalid:me/notes.git";
    scratch.git(&["remote", "set-url", "origin", address]);
    let folder = scratch.work.with_file_name("programs");
    std::fs::create_dir(&folder).unwrap();
    let _programs =
        git_calls::test_git::stand_in::install(&folder, std::time::Duration::from_secs(60));
    let ssh_says = |line: &str| {
        test_git_settings::write_stand_in(
            &folder.join("ssh"),
            &format!("echo '{line}' >&2\nexit 255"),
        );
        [
            git_fetch(scratch.vault()).map(|_| ()).unwrap_err(),
            git_pull(scratch.vault()).map(|_| ()).unwrap_err(),
        ]
    };

    let refused = "git@git.example.invalid: Permission denied (publickey).";
    for error in ssh_says(refused) {
        assert_eq!(error, "remote-auth: … Permission denied (publickey).");
    }
    // Not a sign-in: nothing answered at that address, or nothing is kept there.
    for line in [
        "ssh: connect to host git.example.invalid port 22: Permission denied",
        "ssh: Could not resolve hostname git.example.invalid",
        "ERROR: Repository not found.",
    ] {
        for error in ssh_says(line) {
            assert_eq!(error, format!("remote-unreachable: {line}"));
        }
    }
}

/// Whatever comes between the two halves of a pull: another branch is merged into by nobody's word,
/// and what was received stands, though Git collects what nothing names.
#[test]
fn a_pull_merges_what_it_received_into_the_branch_it_received_it_for() {
    let scratch = Scratch::new("remote-between-halves");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.commit("theirs.md", "theirs");
    let theirs = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["push", "-q", "origin", "main"]);
    scratch.git(&["reset", "-q", "--hard", "HEAD~1"]);
    let ours = scratch.git(&["rev-parse", "HEAD"]);
    let vault = GrantedVault::named_or_code(&scratch.vault()).unwrap();
    let received = receive(&a_turn(), &vault).unwrap();

    let is_refused = || {
        let refused = merge_received(&a_turn(), &vault, &received).unwrap_err();
        assert!(refused.starts_with("pull-branch-changed"), "{refused}");
        assert_eq!(scratch.git(&["rev-parse", "HEAD"]), ours);
    };
    scratch.git(&["switch", "-q", "-c", "other", "--track", "origin/main"]);
    scratch.git(&["reset", "-q", "--hard", &ours]);
    is_refused();
    scratch.git(&["switch", "-q", "main"]);
    scratch.git(&["branch", "-q", "--set-upstream-to", "other"]);
    is_refused();
    scratch.git(&["branch", "-q", "--set-upstream-to", "origin/main"]);

    scratch.git(&["reflog", "expire", "--expire=now", "--all"]);
    scratch.git(&["gc", "-q", "--prune=now"]);
    merge_received(&a_turn(), &vault, &received).unwrap();
    assert_eq!(scratch.git(&["rev-parse", "main"]), theirs);
}

#[test]
fn a_connected_code_folder_receives_from_origin_and_no_other_folder_does() {
    let scratch = Scratch::new("fetch-code-folder");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "two.md", "two");
    let before = scratch.git(&["rev-parse", "origin/main"]);
    let elsewhere = scratch.work.with_file_name("elsewhere");
    std::fs::create_dir_all(&elsewhere).unwrap();
    let turns = Turns::of_the_app();
    let fetched = || fetch_code_folder(&turns, &scratch.work.to_string_lossy());
    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&elsewhere));
    assert!(fetched().is_err());
    assert_eq!(scratch.git(&["rev-parse", "origin/main"]), before);
    granted_vault::grant_source_root(&scratch.work);
    assert_eq!(fetched(), Ok(true));
    assert_ne!(scratch.git(&["rev-parse", "origin/main"]), before);
}

#[test]
fn a_code_folder_receives_nothing_for_a_repository_that_is_not_its_own() {
    let scratch = Scratch::new("fetch-of-another");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "two.md", "two");
    let before = scratch.git(&["rev-parse", "origin/main"]);
    let (inside, names_it) = (
        scratch.work.join("inside"),
        scratch.work.with_file_name("names-it"),
    );
    std::fs::create_dir_all(&inside).unwrap();
    std::fs::create_dir_all(&names_it).unwrap();
    let line = format!("gitdir: {}\n", scratch.work.join(".git").display());
    std::fs::write(names_it.join(".git"), line).unwrap();
    let _scope = granted_vault::EnforcedScope::granting(&[]);
    for folder in [inside, names_it] {
        granted_vault::grant_source_root(&folder);
        let fetched = fetch_code_folder(&Turns::of_the_app(), &folder.to_string_lossy());
        assert_eq!(fetched, Ok(false), "{}", folder.display());
    }
    assert_eq!(scratch.git(&["rev-parse", "origin/main"]), before);
}

#[test]
fn a_fetch_leaves_the_persons_own_branches_and_tags_whatever_the_repository_asks_for() {
    let scratch = Scratch::new("fetch-into-a-mirror");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "two.md", "two");
    scratch.git(&["branch", "lonely"]);
    scratch.git(&["tag", "mine"]);
    let own = ["for-each-ref", "refs/heads", "refs/tags"];
    let before = scratch.git(&own);
    let _scope = granted_vault::EnforcedScope::granting(&[]);
    granted_vault::grant_source_root(&scratch.work);
    let fetched = || fetch_code_folder(&Turns::of_the_app(), &scratch.work.to_string_lossy());

    scratch.git(&["config", "fetch.pruneTags", "true"]);
    assert_eq!(fetched(), Ok(true));
    assert_eq!(scratch.git(&own), before);

    let mirrors = "+refs/heads/*:refs/heads/*";
    scratch.git(&["config", "remote.origin.fetch", mirrors]);
    scratch.git(&["switch", "-q", "--detach"]);
    assert_eq!(fetched(), Ok(false));
    assert_eq!(scratch.git(&own), before);
}

/// The open branch was never pushed. What `origin` has is asked for all the same, and a name it no longer has
/// goes.
#[test]
fn a_fetch_on_a_branch_without_an_upstream_asks_origin() {
    let scratch = Scratch::new("fetch-no-upstream");
    scratch.git(&["switch", "-q", "-c", "mine"]);
    let result = git_fetch(scratch.vault()).unwrap();
    assert!(!result.ok, "there is no remote to ask");
    assert_eq!(result.summary, "remote-no-upstream");

    scratch.add_origin();
    scratch.git(&["push", "-q", "origin", "main", "main:gone"]);
    push_from_another_computer(&scratch, "two.md", "two");
    let origin = scratch.git(&["remote", "get-url", "origin"]);
    scratch.git(&["-C", &origin, "branch", "-q", "-D", "gone"]);

    let result = git_fetch(scratch.vault()).unwrap();
    assert!(result.ok);
    assert_eq!(
        (result.upstream.as_str(), result.ahead, result.behind),
        ("", None, None)
    );
    let at_origin = scratch.git(&["-C", &origin, "rev-parse", "main"]);
    let here = |name: &str| scratch.git(&["for-each-ref", "--format=%(objectname)", name]);
    assert_eq!(here("refs/remotes/origin/main"), at_origin);
    assert_eq!(here("refs/remotes/origin/gone"), "");

    // In a mirror the pruning would take this very branch.
    let mirror = "+refs/heads/*:refs/heads/*";
    scratch.git(&["config", "remote.origin.fetch", mirror]);
    let before = scratch.git(&["for-each-ref"]);
    let refused = git_fetch(scratch.vault()).unwrap_err();
    assert_eq!(refused, "remote-writes-over-branches: remote.origin.fetch");
    assert_eq!(scratch.git(&["for-each-ref"]), before);
}

type Trap = (&'static str, fn(&Scratch), &'static str);

/// Each way a repository can lead a press over `mine`, with what the refusal names.
fn traps() -> Vec<Trap> {
    fn mirrored(scratch: &Scratch) {
        let setting = [
            "config",
            "remote.origin.fetch",
            "+refs/heads/*:refs/heads/*",
        ];
        scratch.git(&setting);
    }
    fn through_a_name(scratch: &Scratch) {
        let name = "refs/remotes/origin/main";
        scratch.git(&[
            "config",
            "remote.origin.fetch",
            &format!("+refs/heads/main:{name}"),
        ]);
        scratch.git(&["symbolic-ref", name, "refs/heads/mine"]);
    }
    #[cfg(unix)]
    fn through_a_link(scratch: &Scratch) {
        let origins = scratch.work.join(".git/refs/remotes/origin");
        std::fs::remove_dir_all(&origins).unwrap();
        std::os::unix::fs::symlink("../heads", &origins).unwrap();
    }
    vec![
        ("mirror", mirrored, "remote.origin.fetch"),
        ("name", through_a_name, "refs/remotes/origin/main"),
        #[cfg(unix)]
        ("link", through_a_link, ".git/refs/remotes/origin"),
    ]
}

/// On `main`, behind what origin has, with a commit on `mine` that was never sent.
fn with_mine(name: &str) -> Scratch {
    let scratch = Scratch::new(name);
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    push_from_another_computer(&scratch, "two.md", "two");
    scratch.git(&["switch", "-q", "-c", "mine"]);
    scratch.commit("mine.md", "mine");
    scratch.git(&["switch", "-q", "main"]);
    scratch
}

#[test]
fn a_fetch_and_a_pull_stop_before_they_write_over_a_branch() {
    for (trap, set, named) in traps() {
        let scratch = with_mine(&format!("over-{trap}"));
        set(&scratch);
        let before = scratch.git(&["for-each-ref"]);
        let refused = format!("remote-writes-over-branches: {named}");
        assert_eq!(git_fetch(scratch.vault()).unwrap_err(), refused, "{trap}");
        assert_eq!(git_pull(scratch.vault()).unwrap_err(), refused, "{trap}");
        assert!(
            !fetch_prune_origin(&Turns::of_the_app(), &scratch.work),
            "{trap}"
        );
        assert_eq!(scratch.git(&["for-each-ref"]), before, "{trap}");
        assert_eq!(scratch.git(&["status", "--porcelain"]), "", "{trap}");
    }
}

/// A merge notes in `ORIG_HEAD` where the branch stood, and so over the branch that stands for.
#[test]
fn a_pull_stops_where_its_note_would_go_over_a_branch() {
    for diverged in [false, true] {
        let scratch = with_mine("over-former-head");
        if diverged {
            scratch.commit("three.md", "three");
        }
        scratch.git(&["symbolic-ref", "ORIG_HEAD", "refs/heads/mine"]);
        let own = ["for-each-ref", "refs/heads"];
        let before = scratch.git(&own);
        let refused = git_pull(scratch.vault()).unwrap_err();
        assert_eq!(refused, "former-head-is-branch: .git/ORIG_HEAD -> mine");
        assert_eq!(scratch.git(&own), before);
        // As the page says to.
        std::fs::remove_file(scratch.work.join(".git/ORIG_HEAD")).unwrap();
        git_pull(scratch.vault()).expect("it pulls then");
        assert!(scratch.work.join("two.md").exists());
    }
}
