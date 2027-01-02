use super::*;
use crate::test_support::presses::{git_push_only, git_set_remote};
use git_history::commands::git_status;
use shown_changes::test_support::Scratch;
use std::fs;

/// Presses Push for the branch that is checked out, as the screen shows it now.
fn push(scratch: &Scratch, set_upstream: bool) -> Result<PushOnlyOutcome, String> {
    // In full: beside a tag of its name Git shortens the branch to `heads/…`.
    let branch = scratch.git(&["symbolic-ref", "HEAD"]);
    git_push_only(
        scratch.vault(),
        branch.replace("refs/heads/", ""),
        scratch.git(&["rev-parse", "HEAD"]),
        git_status(scratch.vault()).unwrap().upstream,
        set_upstream,
    )
}

/// Only commits are sent, so work under way neither goes along nor holds them back.
#[test]
fn what_no_commit_holds_does_not_stop_a_push_and_stays_as_it_is() {
    let scratch = Scratch::new("push-beside-work");
    scratch.add_origin();
    scratch.commit("gone.md", "gone");
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.commit("two.md", "two");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    fs::write(scratch.work.join("one.md"), "staged").unwrap();
    scratch.git(&["add", "one.md"]);
    fs::write(scratch.work.join("one.md"), "not staged").unwrap();
    fs::remove_file(scratch.work.join("gone.md")).unwrap();
    fs::write(scratch.work.join("new.md"), "new").unwrap();
    let state = || {
        let index = fs::read(scratch.work.join(".git").join("index")).unwrap();
        (scratch.git(&["status", "--porcelain"]), index)
    };
    let before = state();
    assert!(push(&scratch, false).unwrap().pushed);
    assert_eq!(scratch.origin_main(), Some(head.clone()));
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
    assert!(state() == before, "a push changed the work under way");
}

/// The address of a remote may hold a password, so no answer of a push repeats it.
#[test]
fn a_refused_push_does_not_say_the_address() {
    let scratch = Scratch::new("push-says-no-address");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.commit("two.md", "theirs");
    scratch.git(&["push", "-q"]);
    scratch.git(&["reset", "-q", "--hard", "HEAD~1"]);
    scratch.commit("two.md", "ours");
    let told = |wanted: &str| {
        let answer = push(&scratch, false).unwrap();
        assert!(!answer.pushed);
        let told = answer.message.unwrap();
        assert!(told.starts_with(wanted), "{told}");
        assert!(!told.contains("origin.git"), "{told}");
        told
    };
    assert_eq!(told("push-non-fast-forward"), "push-non-fast-forward");

    fs::remove_dir_all(scratch.git(&["config", "remote.origin.url"])).unwrap();
    told("remote-unreachable");
}

#[cfg(unix)]
#[test]
fn a_push_the_remote_refuses_is_no_refused_commit() {
    use std::os::unix::fs::PermissionsExt;
    let scratch = Scratch::new("push-remote-refuses");
    scratch.add_origin();
    let hook = Path::new(&scratch.git(&["config", "remote.origin.url"])).join("hooks/pre-receive");
    fs::create_dir_all(hook.parent().unwrap()).unwrap();
    for (script, words) in [
        ("exit 1", "pre-receive hook declined"),
        ("echo 'Ask Ann first.'\nexit 1", "Ask Ann first."),
    ] {
        fs::write(&hook, format!("#!/bin/sh\n{script}\n")).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        let answer = push(&scratch, true).unwrap();
        assert!(!answer.pushed);
        let told = format!("push-refused-by-remote: {words}");
        assert_eq!(answer.message, Some(told));
    }
}

/// Atlas starts no hook in a push, so what a repository would check there is not checked.
#[cfg(unix)]
#[test]
fn a_push_leaves_no_mark_of_a_pre_push_hook() {
    let scratch = Scratch::new("push-hook");
    scratch.add_origin();
    scratch.hook("pre-push", "touch .git/hook-ran\nexit 1");
    assert!(push(&scratch, true).unwrap().pushed);
    assert!(!scratch.work.join(".git/hook-ran").exists());
}

#[test]
fn push_only_refuses_a_changed_branch_or_head() {
    let scratch = Scratch::new("push-stale-ref");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let shown = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["checkout", "-qb", "another"]);
    assert_eq!(
        git_push_only(
            scratch.vault(),
            "main".into(),
            shown.clone(),
            Some("origin/main".into()),
            false
        )
        .unwrap_err(),
        "push-state-changed"
    );
    scratch.git(&["checkout", "-q", "main"]);
    scratch.commit("next.md", "next");
    assert_eq!(
        git_push_only(
            scratch.vault(),
            "main".into(),
            shown.clone(),
            Some("origin/main".into()),
            false
        )
        .unwrap_err(),
        "push-state-changed"
    );
    assert_eq!(scratch.origin_main(), Some(shown));
}

#[test]
fn push_only_ignores_matching_refspec_and_follow_tags_configuration() {
    let scratch = Scratch::new("push-isolated-ref");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.git(&["checkout", "-qb", "other"]);
    scratch.commit("other.md", "other");
    scratch.git(&["push", "-q", "origin", "other"]);
    scratch.commit("other-next.md", "other-next");
    let other_before = scratch.git(&["rev-parse", "refs/remotes/origin/other"]);
    scratch.git(&["checkout", "-q", "main"]);
    scratch.commit("next.md", "next");
    scratch.git(&["tag", "-a", "unrelated", "-m", "tag"]);
    scratch.git(&["config", "push.default", "matching"]);
    scratch.git(&["config", "push.followTags", "true"]);
    scratch.git(&["config", "push.pushOption", "unexpected-data"]);
    scratch.git(&["config", "push.recurseSubmodules", "on-demand"]);
    scratch.git(&["config", "remote.origin.push", "+refs/heads/*:refs/heads/*"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = git_push_only(
        scratch.vault(),
        "main".into(),
        head.clone(),
        Some("origin/main".into()),
        false,
    )
    .unwrap();
    assert!(result.pushed);
    assert_eq!(scratch.origin_main(), Some(head));
    let refs = scratch.git(&["ls-remote", "origin"]);
    assert!(refs.contains(&format!("{other_before}\trefs/heads/other")));
    assert!(!refs.contains("refs/tags/unrelated"));
}

#[test]
fn push_only_first_send_sets_upstream_after_sending() {
    let scratch = Scratch::new("push-only-first");
    scratch.add_origin();
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = git_push_only(scratch.vault(), "main".into(), head.clone(), None, true).unwrap();
    assert!(result.pushed && result.upstream_set);
    assert_eq!(scratch.origin_main(), Some(head));
    assert_eq!(
        git_status(scratch.vault()).unwrap().upstream.as_deref(),
        Some("origin/main")
    );
}

/// `git switch -c fix/x origin/main` leaves the new branch tracking `main`. Its upstream is then
/// where it came from, not where it goes: a push by that setting would land it on `main`.
#[test]
fn a_branch_that_tracks_another_name_is_not_sent_there() {
    let scratch = Scratch::new("push-other-name");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let sent = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["switch", "-q", "-c", "fix/x", "--track", "origin/main"]);
    // The setting under which plain `git push` would go to the upstream too.
    scratch.git(&["config", "push.default", "upstream"]);
    scratch.commit("one.md", "unreviewed");
    let head = scratch.git(&["rev-parse", "HEAD"]);

    let refused = git_push_only(
        scratch.vault(),
        "fix/x".into(),
        head,
        Some("origin/main".into()),
        false,
    );
    assert_eq!(scratch.origin_main().as_deref(), Some(sent.as_str()));
    let refused = refused.unwrap_err();
    assert!(refused.starts_with("push-other-branch"), "{refused}");

    // The way out the message names.
    scratch.git(&["push", "-q", "-u", "origin", "HEAD"]);
    scratch.commit("one.md", "again");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let done = git_push_only(
        scratch.vault(),
        "fix/x".into(),
        head,
        Some("origin/fix/x".into()),
        false,
    )
    .unwrap();
    assert!(done.pushed);
    assert_eq!(scratch.origin_main().as_deref(), Some(sent.as_str()));
}

/// Settings that pick a destination for a plain `git push` pick none for a press: the commit goes to
/// the branch of the same name on the remote it follows, and nothing else on a remote moves.
#[test]
fn a_push_goes_where_it_says_whatever_the_push_settings() {
    let cases: [(&str, &str, &str); 6] = [
        ("mapped", "remote.origin.push", "HEAD:refs/heads/main"),
        ("matching", "push.default", "matching"),
        ("mirror", "remote.origin.mirror", "true"),
        ("push-default", "remote.pushDefault", "fork"),
        ("push-remote", "branch.fix/x.pushRemote", "fork"),
        ("tag", "push.default", "simple"),
    ];
    for (case, key, value) in cases {
        let scratch = Scratch::new(&format!("push-settings-{case}"));
        scratch.add_origin();
        scratch.git(&["push", "-q", "-u", "origin", "main"]);
        let sent_main = scratch.git(&["rev-parse", "HEAD"]);
        let fork = scratch.work.join(".git/fork.git");
        let fork = fork.to_string_lossy();
        scratch.git(&["init", "-q", "--bare", &fork]);
        scratch.git(&["remote", "add", "fork", &fork]);
        scratch.commit("main.md", "unsent on main");
        scratch.git(&["switch", "-q", "-c", "fix/x", "HEAD~1"]);
        scratch.git(&["push", "-q", "-u", "origin", "fix/x"]);
        // A tag of the branch's name makes Git shorten the branch to `heads/fix/x`.
        scratch.git(&["tag", "fix/x"]);
        scratch.git(&["config", key, value]);

        scratch.commit("one.md", case);
        let sent = push(&scratch, false).unwrap();
        assert!(sent.pushed, "{case}: {:?}", sent.message);
        assert_eq!(scratch.origin_main(), Some(sent_main), "{case}");
        let head = scratch.git(&["rev-parse", "HEAD"]);
        let on = |remote: &str| scratch.git(&["ls-remote", remote, "refs/heads/fix/x"]);
        assert_eq!(on("origin"), format!("{head}\trefs/heads/fix/x"), "{case}");
        assert_eq!(on("fork"), "", "{case}");
    }
}

/// The branch's settings can already name where a first send goes: its remote branch was deleted
/// after a merge and pruned, or the clone fetches one branch and keeps no tracking ref for others.
#[test]
fn a_first_send_goes_where_the_branch_is_already_set_to_go() {
    for case in ["pruned", "single-branch"] {
        let scratch = Scratch::new(&format!("push-set-already-{case}"));
        scratch.add_origin();
        scratch.git(&["push", "-q", "-u", "origin", "main"]);
        scratch.git(&["switch", "-q", "-c", "fix/x"]);
        if case == "pruned" {
            scratch.git(&["push", "-q", "-u", "origin", "HEAD"]);
            scratch.git(&["push", "-q", "origin", "--delete", "fix/x"]);
            scratch.git(&["fetch", "-q", "--prune"]);
        } else {
            let one = "+refs/heads/main:refs/remotes/origin/main";
            scratch.git(&["config", "remote.origin.fetch", one]);
            scratch.git(&["push", "-q", "-u", "origin", "HEAD"]);
        }
        let sent = || {
            let listed = scratch.git(&["ls-remote", "origin", "refs/heads/fix/x"]);
            assert_eq!(
                listed.split_whitespace().next(),
                Some(scratch.git(&["rev-parse", "HEAD"]).as_str()),
                "{case}"
            );
        };

        for text in ["first", "again"] {
            scratch.commit("one.md", text);
            let is_first = git_status(scratch.vault()).unwrap().upstream.is_none();
            let done = push(&scratch, is_first).unwrap();
            assert!(
                done.pushed && done.upstream_set,
                "{case}: {:?}",
                done.message
            );
            sent();
        }
    }
}

/// Git shortens `origin/fix/x` to `remotes/origin/fix/x` beside a local branch of that name.
#[test]
fn a_local_branch_named_like_the_upstream_does_not_stop_a_push() {
    let scratch = Scratch::new("push-shadowed-upstream");
    scratch.add_origin();
    scratch.git(&["branch", "origin/main"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let first = git_push_only(scratch.vault(), "main".into(), head, None, true).unwrap();
    assert!(first.pushed && first.upstream_set);
    assert_eq!(
        git_status(scratch.vault()).unwrap().upstream.as_deref(),
        Some("origin/main")
    );
    scratch.commit("one.md", "next");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let upstream = Some("origin/main".into());
    let next = git_push_only(
        scratch.vault(),
        "main".into(),
        head.clone(),
        upstream,
        false,
    );
    assert!(next.unwrap().pushed);
    assert_eq!(scratch.origin_main(), Some(head));
}

#[test]
fn push_only_does_not_replace_an_unfetched_configured_upstream() {
    let scratch = Scratch::new("push-unfetched-upstream");
    scratch.add_origin();
    scratch.git(&["config", "branch.main.remote", "other"]);
    scratch.git(&["config", "branch.main.merge", "refs/heads/main"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(git_status(scratch.vault()).unwrap().upstream, None);
    let result = git_push_only(scratch.vault(), "main".into(), head, None, true);
    assert_eq!(result.unwrap_err(), "push-existing-upstream");
    assert_eq!(scratch.origin_main(), None);
    assert_eq!(scratch.git(&["config", "branch.main.remote"]), "other");
}

#[test]
fn push_only_refuses_multiple_push_urls_before_any_destination_changes() {
    let scratch = Scratch::new("push-multiple-destinations");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("next.md", "next");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let original_url = scratch.git(&["remote", "get-url", "origin"]);
    scratch.git(&[
        "remote",
        "set-url",
        "--add",
        "--push",
        "origin",
        &original_url,
    ]);
    scratch.git(&[
        "remote",
        "set-url",
        "--add",
        "--push",
        "origin",
        "/nonexistent/atlas-second-remote.git",
    ]);
    let result = git_push_only(
        scratch.vault(),
        "main".into(),
        head.clone(),
        Some("origin/main".into()),
        false,
    );
    assert_eq!(result.unwrap_err(), "push-multiple-destinations");
    assert_eq!(scratch.origin_main(), Some(before));
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
}

#[test]
fn push_only_refuses_repository_commands_before_contacting_the_remote() {
    for key in [
        "core.sshCommand",
        "core.gitProxy",
        "credential.helper",
        "remote.origin.receivepack",
    ] {
        let scratch = Scratch::new(&format!("push-local-command-{key}"));
        scratch.add_origin();
        scratch.git(&["push", "-q", "-u", "origin", "main"]);
        let before = scratch.git(&["rev-parse", "HEAD"]);
        scratch.commit("next.md", "next");
        let head = scratch.git(&["rev-parse", "HEAD"]);
        let marker = scratch.work.join("command-ran");
        let script = scratch.work.join(".git/marker.sh");
        fs::write(
            &script,
            format!("#!/bin/sh\ntouch '{}'\nexit 1\n", marker.display()),
        )
        .unwrap();
        let command = if key == "credential.helper" {
            format!("!sh {}", script.display())
        } else {
            format!("sh {}", script.display())
        };
        scratch.git(&["config", "--local", key, &command]);
        match key {
            "core.sshCommand" => {
                scratch.git(&[
                    "remote",
                    "set-url",
                    "origin",
                    "ssh://example.invalid/repo.git",
                ]);
            }
            "core.gitProxy" => {
                scratch.git(&[
                    "remote",
                    "set-url",
                    "origin",
                    "git://example.invalid/repo.git",
                ]);
            }
            "credential.helper" => {
                scratch.git(&[
                    "remote",
                    "set-url",
                    "origin",
                    "https://example.invalid/repo.git",
                ]);
            }
            _ => {}
        }
        let result = git_push_only(
            scratch.vault(),
            "main".into(),
            head,
            Some("origin/main".into()),
            false,
        );
        let setting = key.replace(".origin.", ".<name>.");
        let refusal = format!("network-local-command-config: {setting}");
        assert_eq!(result.unwrap_err(), refusal);
        assert!(!marker.exists());
        assert_eq!(scratch.origin_main(), Some(before));
    }
}

#[test]
fn push_only_refuses_commands_from_repository_config_includes() {
    let scratch = Scratch::new("push-local-command-include");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("next.md", "next");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let marker = scratch.work.join("command-ran");
    let include = scratch.work.join(".git").join("atlas-test.conf");
    scratch.git(&[
        "config",
        "--file",
        &include.to_string_lossy(),
        "core.sshCommand",
        &format!("touch '{}'", marker.display()),
    ]);
    scratch.git(&["config", "--local", "include.path", "atlas-test.conf"]);
    scratch.git(&[
        "remote",
        "set-url",
        "origin",
        "ssh://example.invalid/repo.git",
    ]);
    let result = git_push_only(
        scratch.vault(),
        "main".into(),
        head,
        Some("origin/main".into()),
        false,
    );
    assert_eq!(
        result.unwrap_err(),
        "network-local-command-config: core.sshCommand"
    );
    assert!(!marker.exists());
    assert_eq!(scratch.origin_main(), Some(before));
}

#[cfg(unix)]
#[test]
fn push_only_refuses_repository_remote_helper_path() {
    use std::os::unix::fs::PermissionsExt;
    tempfile::allow_names_windows_cannot_have();
    let scratch = Scratch::new("push-local-remote-helper");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("next.md", "next");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let marker = scratch.work.join("command-ran");
    let helper_dir = scratch.work.join("git-remote-..");
    fs::create_dir(&helper_dir).unwrap();
    let helper = helper_dir.join("pwn");
    fs::write(
        &helper,
        format!("#!/bin/sh\ntouch '{}'\n", marker.display()),
    )
    .unwrap();
    fs::set_permissions(&helper, fs::Permissions::from_mode(0o755)).unwrap();
    fs::create_dir(scratch.work.join(".git/info")).unwrap();
    fs::write(scratch.work.join(".git/info/exclude"), "git-remote-..\n").unwrap();
    scratch.git(&["config", "remote.origin.vcs", "../pwn"]);
    let result = git_push_only(
        scratch.vault(),
        "main".into(),
        head,
        Some("origin/main".into()),
        false,
    );
    assert_eq!(
        result.unwrap_err(),
        "network-local-command-config: remote.<name>.vcs"
    );
    assert!(!marker.exists());
    assert_eq!(scratch.origin_main(), Some(before));
}

#[test]
fn push_only_refuses_detached_head_and_preserves_remote_on_failure() {
    let scratch = Scratch::new("push-only-detached-offline");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["checkout", "-q", "--detach"]);
    assert_eq!(
        git_push_only(
            scratch.vault(),
            "main".into(),
            before.clone(),
            Some("origin/main".into()),
            false
        )
        .unwrap_err(),
        "push-state-changed"
    );
    scratch.git(&["checkout", "-q", "main"]);
    scratch.commit("next.md", "next");
    scratch.git(&[
        "remote",
        "set-url",
        "origin",
        "/nonexistent/atlas-test-remote.git",
    ]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = git_push_only(
        scratch.vault(),
        "main".into(),
        head.clone(),
        Some("origin/main".into()),
        false,
    )
    .unwrap();
    assert!(!result.pushed);
    assert!(result.message.is_some());
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(scratch.origin_main(), Some(before));
}

#[test]
fn a_branch_never_sent_goes_to_origin_only_when_asked_to_set_its_upstream() {
    let scratch = Scratch::new("first-send");
    scratch.add_origin();
    // Push alone does not invent a destination.
    assert_eq!(push(&scratch, false).unwrap_err(), "push-no-upstream");
    assert_eq!(scratch.origin_main(), None);
}

#[test]
fn a_registered_remote_is_told_apart_and_the_first_send_sets_the_upstream() {
    // Registering a remote only stores an address; the screen needs a first push or
    // "Connect a remote" is a dead end.
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-publish-test");
    let dir = base.join("vault");
    let remote = base.join("remote.git");
    fs::create_dir_all(&dir).unwrap();
    let git = |cwd: &Path, args: &[&str]| -> String {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(cwd)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    git(&base, &["init", "-q", "--bare", "remote.git"]);
    test_git_settings::repository(&dir, &test_git_settings::TESTER);
    fs::write(dir.join("orders.md"), "---\nkind: domain\n---\n# Orders\n").unwrap();
    git(&dir, &["add", "orders.md"]);
    git(&dir, &["commit", "-qm", "seed"]);
    let vault = dir.to_string_lossy().into_owned();

    let before = git_status(vault.clone()).unwrap();
    assert!(!before.has_origin, "no remote is registered yet");
    assert!(before.upstream.is_none());

    git_set_remote(vault.clone(), remote.to_string_lossy().into_owned()).unwrap();
    let saved = git_status(vault.clone()).unwrap();
    assert!(saved.has_origin, "a registered origin reads as a remote");
    assert!(
        saved.upstream.is_none(),
        "registering an address sends nothing"
    );

    let branch = saved.branch.expect("a branch is checked out");
    let head = git(&dir, &["rev-parse", "HEAD"]);
    let sent = git_push_only(vault.clone(), branch.clone(), head, None, true).unwrap();
    assert!(sent.pushed, "{:?}", sent.message);
    let after = git_status(vault).unwrap();
    assert_eq!(
        after.upstream.as_deref(),
        Some(format!("origin/{branch}").as_str())
    );
    assert_eq!((after.ahead, after.behind), (Some(0), Some(0)));
    assert_eq!(
        git(&remote, &["rev-parse", &format!("refs/heads/{branch}")]),
        git(&dir, &["rev-parse", "HEAD"]),
        "the remote holds the step that was sent"
    );
}

/// A hook of the receiving folder runs whatever the sending side is told, so a folder that came along
/// with the repository is not sent to, however its address is written.
#[cfg(unix)]
#[test]
fn a_push_starts_no_hook_of_a_folder_that_came_with_the_repository() {
    use std::os::unix::fs::PermissionsExt;
    let scratch = Scratch::new("push-into-own-folder");
    let inside = scratch.work.join("remote.git");
    let beside = scratch.work.with_file_name("beside.git");
    let mark = scratch.work.join(".git").join("hook-ran");
    for folder in [&inside, &beside] {
        scratch.git(&[
            "init",
            "-q",
            "--bare",
            "-b",
            "main",
            &folder.to_string_lossy(),
        ]);
        let hook = folder.join("hooks").join("post-receive");
        fs::create_dir(folder.join("hooks")).unwrap();
        fs::write(&hook, format!("#!/bin/sh\ntouch '{}'\n", mark.display())).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    }
    fs::create_dir(scratch.work.join("한 글")).unwrap();
    std::os::unix::fs::symlink(&inside, scratch.work.with_file_name("link")).unwrap();
    scratch.git(&["remote", "add", "origin", "placeholder"]);
    let short = "url../remote.git.insteadOf";
    scratch.git(&["config", short, "https://example.invalid/shop"]);
    let work = scratch.vault();
    let addresses = [
        "./remote.git".to_string(),
        "remote".to_string(),
        "../beside.git".to_string(),
        "https://example.invalid/shop".to_string(),
        format!("{work}/remote.git"),
        format!("{work}/remote"),
        format!("{work}/한 글/../remote.git"),
        format!("{work}/../link"),
        format!("file://{work}/remote.git"),
        format!("file://localhost{work}/%72emote.git"),
    ];
    for address in &addresses {
        scratch.git(&["config", "remote.origin.url", address]);
        let refused = push(&scratch, true);
        assert!(!mark.exists(), "{address}: a hook ran");
        let refused = refused.unwrap_err();
        assert_eq!(refused, "push-into-this-folder");
    }
    // Named in full, a folder elsewhere is the person's own.
    scratch.git(&["config", "remote.origin.url", &beside.to_string_lossy()]);
    assert!(push(&scratch, true).unwrap().pushed);
    assert!(mark.exists());
}

/// The main folder of the repository came along as much as the worktree that is opened.
#[test]
fn a_push_from_a_linked_worktree_does_not_go_into_the_repository_either() {
    let scratch = Scratch::new("push-from-worktree");
    let inside = scratch.work.join("remote.git");
    let inside = inside.to_string_lossy();
    scratch.git(&["init", "-q", "--bare", "-b", "main", &inside]);
    scratch.git(&["remote", "add", "origin", &inside]);
    let linked = scratch.work.with_file_name("linked");
    scratch.git(&["worktree", "add", "-qb", "other", &linked.to_string_lossy()]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let vault = linked.to_string_lossy().into_owned();
    let refused = git_push_only(vault, "other".into(), head, None, true).unwrap_err();
    assert_eq!(refused, "push-into-this-folder");
}

/// Where the repository is decides whether its hooks would run, so no answer sends nothing.
#[cfg(unix)]
#[test]
fn a_push_whose_repository_git_does_not_name_is_not_sent() {
    let scratch = Scratch::new("push-unnamed-repository");
    let elsewhere = scratch.work.with_file_name("elsewhere.git");
    let elsewhere = elsewhere.to_string_lossy();
    scratch.git(&["init", "-q", "--bare", "-b", "main", &elsewhere]);
    scratch.git(&["remote", "add", "origin", &elsewhere]);
    let programs = scratch.work.join(".git/stand-ins");
    std::fs::create_dir_all(&programs).unwrap();
    test_git_settings::git_that_never_finishes(&programs, "--git-common-dir");
    {
        let _installed =
            git_calls::test_git::stand_in::install(&programs, std::time::Duration::from_secs(2));
        let error = push(&scratch, true).map(|_| ()).unwrap_err();
        assert!(error.starts_with("git-read-timeout:"), "{error}");
    }
    assert!(push(&scratch, true).unwrap().pushed);
}

#[test]
fn a_server_is_no_folder() {
    let scratch = Scratch::new("push-addresses");
    for address in [
        "https://example.invalid/shop.git",
        "ssh://git@example.invalid/shop.git",
        "git@example.invalid:shop.git",
        "git@example.invalid:/work/shop.git",
    ] {
        assert!(
            !receiving_folder::came_along(&scratch.work, address).unwrap(),
            "{address}"
        );
    }
}

/// The recorded answers the page's tests are built from. `ATLAS_WRITE_GIT_SCREEN=1` rewrites them.
#[cfg(target_os = "macos")]
#[test]
fn the_recorded_pushes_are_what_rust_answers() {
    let mut calls = Vec::new();
    let mut record = |state: &str, scratch: &Scratch, is_first: bool| {
        let upstream = git_status(scratch.vault()).unwrap().upstream;
        let args = serde_json::json!({
            "expectedBranch": "main",
            "expectedHead": "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
            "expectedUpstream": upstream,
            "setUpstream": is_first,
        });
        let call = match push(scratch, is_first) {
            Ok(answer) => serde_json::json!({ "state": state, "args": args, "answer": answer }),
            Err(error) => serde_json::json!({ "state": state, "args": args, "error": error }),
        };
        let origin = scratch.work.with_file_name("origin.git");
        let call = call
            .to_string()
            .replace(&*origin.to_string_lossy(), "/work/origin.git");
        calls.push(serde_json::from_str::<serde_json::Value>(&call).unwrap());
    };
    let scratch = Scratch::new("recorded-push");
    record("no remote", &scratch, false);
    scratch.add_origin();
    record("the first push", &scratch, true);
    fs::write(scratch.work.join("one.md"), "work under way").unwrap();
    record("beside work under way", &scratch, false);
    scratch.git(&["commit", "-qam", "on the remote"]);
    scratch.git(&["push", "-q"]);
    scratch.git(&["reset", "-q", "--soft", "HEAD~1"]);
    scratch.commit("two.md", "here");
    record("the remote has more", &scratch, false);
    let origin = scratch.git(&["config", "remote.origin.url"]);
    scratch.git(&["config", "remote.origin.url", "./remote.git"]);
    record("the remote is a folder of the repository", &scratch, false);
    scratch.git(&["config", "remote.origin.url", &origin]);
    scratch.git(&["config", "--add", "remote.origin.pushurl", &origin]);
    scratch.git(&["config", "--add", "remote.origin.pushurl", "/elsewhere.git"]);
    record("two destinations", &scratch, false);

    let text = serde_json::to_string_pretty(&calls).unwrap() + "\n";
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/git-screen");
    let file = folder.join("git_push_only.json");
    if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
        fs::write(&file, &text).unwrap();
    }
    let kept = fs::read_to_string(&file).unwrap_or_default();
    assert!(
        kept == text,
        "{} is not what Rust answers: \
                run ATLAS_WRITE_GIT_SCREEN=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-review --lib snapshot",
        file.display()
    );
}
