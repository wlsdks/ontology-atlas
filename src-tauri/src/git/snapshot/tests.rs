use super::*;
use crate::git::remote::git_set_remote;
use crate::git::status::git_status;
use crate::git::test_support::Scratch;
use std::fs;

mod kept_on_disk;
mod unseen_edits;

#[test]
fn push_only_does_not_record_an_unseen_change() {
    for kind in ["untracked", "modified", "deleted", "staged"] {
        let scratch = Scratch::new(&format!("push-unseen-{kind}"));
        scratch.add_origin();
        scratch.git(&["push", "-q", "-u", "origin", "main"]);
        assert!(scratch.git(&["status", "--porcelain"]).is_empty());
        let before = scratch.git(&["rev-parse", "HEAD"]);
        match kind {
            "untracked" => fs::write(scratch.work.join("unseen.md"), "unreviewed").unwrap(),
            "modified" | "staged" => fs::write(scratch.work.join("one.md"), "unreviewed").unwrap(),
            "deleted" => fs::remove_file(scratch.work.join("one.md")).unwrap(),
            _ => unreachable!(),
        }
        if kind == "staged" {
            scratch.git(&["add", "one.md"]);
        }
        let dirty = scratch.git(&["status", "--porcelain"]);
        let error = git_push_only(
            scratch.vault(),
            "main".into(),
            before.clone(),
            Some("origin/main".into()),
            false,
        )
        .unwrap_err();
        assert_eq!(error, "push-folder-changed");
        assert_eq!(scratch.git(&["status", "--porcelain"]), dirty);
        assert_eq!(scratch.git(&["rev-parse", "HEAD"]), before);
        assert_eq!(scratch.origin_main(), Some(before));
    }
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

    fs::write(scratch.work.join("one.md"), "more").unwrap();
    let recorded = git_snapshot(scratch.vault(), None, Some(true), None).unwrap();
    assert_eq!(scratch.origin_main().as_deref(), Some(sent.as_str()));
    assert!(recorded.committed);
    let push = recorded.push.unwrap();
    assert!(!push.pushed);
    let message = push.message.unwrap();
    assert!(message.starts_with("push-other-branch"), "{message}");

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
fn commit_and_push_sends_where_it_says_whatever_the_push_settings() {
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

        fs::write(scratch.work.join("one.md"), case).unwrap();
        let push = git_snapshot(scratch.vault(), None, Some(true), None)
            .unwrap()
            .push
            .unwrap();
        assert!(push.pushed, "{case}: {:?}", push.message);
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

        fs::write(scratch.work.join("one.md"), case).unwrap();
        let push = git_snapshot(scratch.vault(), None, Some(true), Some(true))
            .unwrap()
            .push
            .unwrap();
        assert!(push.pushed, "{case}: {:?}", push.message);
        assert_eq!(push.message, None, "{case}");
        sent();

        scratch.commit("one.md", "again");
        let head = scratch.git(&["rev-parse", "HEAD"]);
        let upstream = git_status(scratch.vault()).unwrap().upstream;
        let first = upstream.is_none();
        let done = git_push_only(scratch.vault(), "fix/x".into(), head, upstream, first).unwrap();
        assert!(done.pushed && done.upstream_set, "{case}");
        sent();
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

        // The snapshot's own push: the commit stays here and nothing is sent.
        let sent = git_snapshot(scratch.vault(), None, Some(true), None).unwrap();
        let outcome = sent.push.expect("a push was asked for, so it is answered");
        assert!(!outcome.pushed);
        assert_eq!(outcome.message, Some(refusal));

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
    let refused = git_snapshot(scratch.vault(), None, Some(true), None).unwrap();
    let outcome = refused
        .push
        .expect("a push was asked for, so it is answered");
    assert!(!outcome.pushed);
    assert_eq!(outcome.message.as_deref(), Some("push-no-upstream"));
    assert_eq!(scratch.origin_main(), None);

    // `origin/main` becomes the upstream that Push, Pull and Fetch follow.
    let sent = git_snapshot(scratch.vault(), None, Some(true), Some(true)).unwrap();
    assert!(!sent.committed);
    assert!(sent.push.expect("answered").pushed);
    assert_eq!(
        scratch.origin_main(),
        Some(scratch.git(&["rev-parse", "HEAD"]))
    );
    let status = git_status(scratch.vault()).unwrap();
    assert_eq!(status.upstream.as_deref(), Some("origin/main"));
    assert_eq!((status.ahead, status.behind), (Some(0), Some(0)));
}

#[test]
fn push_with_nothing_to_record_still_sends_the_steps_already_made() {
    let scratch = Scratch::new("push-recorded");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.commit("two.md", "two");
    assert_eq!(git_status(scratch.vault()).unwrap().ahead, Some(1));

    let result = git_snapshot(scratch.vault(), None, Some(true), None).unwrap();
    assert!(!result.committed);
    assert_eq!(result.reason.as_deref(), Some("no-changes"));
    assert!(result.push.expect("answered").pushed);
    assert_eq!(
        scratch.origin_main(),
        Some(scratch.git(&["rev-parse", "HEAD"]))
    );
}

#[test]
fn a_detached_head_sends_nothing_even_when_asked_to_set_an_upstream() {
    let scratch = Scratch::new("detached");
    scratch.add_origin();
    scratch.git(&["checkout", "-q", "--detach"]);

    let result = git_snapshot(scratch.vault(), None, Some(true), Some(true)).unwrap();
    let outcome = result.push.expect("answered");
    assert!(!outcome.pushed);
    assert_eq!(outcome.message.as_deref(), Some("push-detached-head"));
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
    git(&dir, &["init", "-q"]);
    git(&dir, &["config", "user.email", "test@example.invalid"]);
    git(&dir, &["config", "user.name", "atlas test"]);
    git(&dir, &["config", "commit.gpgsign", "false"]);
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

    let plain = git_snapshot(vault.clone(), None, Some(true), None).unwrap();
    let refused = plain.push.expect("a push was asked for");
    assert!(!refused.pushed);
    assert!(refused.message.unwrap().starts_with("push-no-upstream"));

    let first = git_snapshot(vault.clone(), None, Some(true), Some(true)).unwrap();
    assert!(!first.committed);
    let sent = first.push.expect("a push was asked for");
    assert!(sent.pushed, "{:?}", sent.message);
    let after = git_status(vault.clone()).unwrap();
    let branch = after.branch.clone().expect("a branch is checked out");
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

    git(&dir, &["checkout", "-q", "--detach"]);
    let detached = git_snapshot(vault, None, Some(true), Some(true)).unwrap();
    let refused = detached.push.expect("a push was asked for");
    assert!(!refused.pushed);
    assert!(refused.message.unwrap().starts_with("push-detached-head"));
}

/// Git quotes a name holding a space in its line-based status, so the add matched no file and the
/// snapshot failed as a rejected commit.
#[test]
fn a_snapshot_records_a_name_with_a_space_and_reads_its_concept() {
    let scratch = Scratch::new("name-with-space");
    fs::write(
        scratch.work.join("Meeting notes.md"),
        "---\nkind: document\nslug: meeting-notes\n---\n",
    )
    .unwrap();

    let result = git_snapshot(scratch.vault(), None, None, None).unwrap();

    assert!(result.committed);
    let file = &result.files[0];
    assert_eq!(file.path, "Meeting notes.md");
    assert_eq!(file.kind.as_deref(), Some("document"));
    assert_eq!(file.slug, "meeting-notes");
    assert!(scratch.git(&["status", "--porcelain"]).is_empty());
}

/// A pre-commit hook that never finishes left the snapshot waiting with it. Past the deadline the
/// commit is stopped with every process the hook started, nothing is recorded, and the person is
/// told Git did not finish in time. Git took its locks away, so the next commit works.
#[cfg(unix)]
#[test]
fn a_hook_that_does_not_finish_is_stopped_at_the_deadline() {
    let scratch = Scratch::new("snapshot-hook-hangs");
    scratch.hook("pre-commit", "echo $$ > .git/hook-pid\nsleep 45");
    fs::write(scratch.work.join("two.md"), "two").unwrap();
    let head = scratch.git(&["rev-parse", "HEAD"]);

    let started = std::time::Instant::now();
    let error = git_snapshot(scratch.vault(), None, None, None).unwrap_err();

    assert!(
        started.elapsed() < std::time::Duration::from_secs(35),
        "the snapshot waited {:?} for the hook",
        started.elapsed()
    );
    assert!(error.starts_with("git-timeout"), "{error}");
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(scratch.locks(), Vec::<String>::new());
    let hook = scratch.written_pid("hook-pid");
    let gone = std::time::Instant::now();
    while crate::child_process::signal::process_is_signallable(hook) {
        assert!(
            gone.elapsed() < std::time::Duration::from_secs(10),
            "the hook outlived its commit"
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
    }

    scratch.hook("pre-commit", "exit 0");
    assert!(
        git_snapshot(scratch.vault(), None, None, None)
            .unwrap()
            .committed
    );
}

/// Git's own words for a commit it could not sign are still classified while the commit keeps the
/// person's locale for its hooks.
#[test]
fn a_commit_git_could_not_sign_is_named_as_a_signing_failure() {
    let scratch = Scratch::new("snapshot-gpg");
    scratch.git(&["config", "commit.gpgsign", "true"]);
    scratch.git(&["config", "gpg.program", "/dev/null/no-signer"]);
    fs::write(scratch.work.join("two.md"), "two").unwrap();

    let error = git_snapshot(scratch.vault(), None, None, None).unwrap_err();

    assert!(error.starts_with("gpg-sign-failed"), "{error}");
}
