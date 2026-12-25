use super::*;
use serde_json::{Value, json};
use shown_changes::test_support::Scratch;

/// Another clone of the scratch remote, where the incoming commits are written.
struct Colleague(std::path::PathBuf);

impl Colleague {
    fn git(&self, args: &[&str]) -> String {
        let out = std::process::Command::new("git")
            .args([
                "-c",
                "user.name=Mina Outside",
                "-c",
                "user.email=mina@example.invalid",
                "-c",
                "core.autocrlf=false",
            ])
            .args(args)
            .current_dir(&self.0)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn commit(&self, file: &str, text: &str, subject: &str) {
        fs::write(self.0.join(file), text).unwrap();
        self.git(&["add", file]);
        self.git(&["commit", "-qm", subject]);
    }
}

/// `docs/shared.md` and `docs/quiet.md` on the remote, followed by `main` here, and a second clone.
fn followed(name: &str) -> (Scratch, String, Colleague) {
    let scratch = Scratch::new(name);
    let vault = scratch.work.join("docs");
    fs::create_dir_all(&vault).unwrap();
    scratch.commit("docs/shared.md", "base\n");
    scratch.commit("docs/quiet.md", "quiet\n");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let remote = scratch.git(&["remote", "get-url", "origin"]);
    let clone = scratch.work.parent().unwrap().join("colleague");
    scratch.git(&[
        "clone",
        "-q",
        "-b",
        "main",
        &remote,
        &clone.to_string_lossy(),
    ]);
    (
        scratch,
        vault.to_string_lossy().into_owned(),
        Colleague(clone),
    )
}

fn sent(answer: &GitIncoming) -> Value {
    serde_json::to_value(answer).unwrap()
}

#[test]
fn incoming_commits_are_named_and_nothing_is_sent() {
    let (scratch, vault, colleague) = followed("incoming-three");
    colleague.commit("docs/shared.md", "theirs\n", "Say what an order is");
    colleague.commit("docs/new.md", "new\n", "Add the refund");
    colleague.commit("docs/quiet.md", "louder\n", "Raise the voice");
    colleague.commit("private.txt", "x\n", "Outside secret plan");
    colleague.git(&["push", "-q", "origin", "main"]);
    let remote_head = colleague.git(&["rev-parse", "HEAD"]);
    scratch.commit("docs/shared.md", "ours\n");
    scratch.commit("docs/mine.md", "mine\n");

    let before_fetch = git_incoming(vault.clone()).unwrap();
    assert_eq!(before_fetch.total, Some(0), "only as of the last fetch");
    scratch.git(&["fetch", "-q"]);
    let here = scratch.git(&["rev-parse", "HEAD"]);
    let answer = git_incoming(vault).unwrap();

    assert_eq!(answer.upstream.as_deref(), Some("origin/main"));
    assert!(answer.last_check.is_some());
    assert_eq!((answer.total, answer.in_folder), (Some(4), Some(3)));
    let sent = sent(&answer);
    let subjects: Vec<&Value> = sent["commits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|commit| &commit["subject"])
        .collect();
    assert_eq!(
        subjects,
        ["Raise the voice", "Add the refund", "Say what an order is"]
    );
    assert_eq!(sent["commits"][2]["files"][0]["path"], "docs/shared.md");
    assert_eq!(
        sent["shared"],
        json!([{ "path": "docs/shared.md", "committedHere": true, "uncommittedHere": false }])
    );
    for outside in ["Outside secret plan", "private.txt"] {
        assert!(!sent.to_string().contains(outside), "{outside} left Rust");
    }
    assert_eq!(scratch.origin_main(), Some(remote_head), "nothing is sent");
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), here);
}

#[test]
fn an_incoming_document_that_is_uncommitted_here_is_shared() {
    let (scratch, vault, colleague) = followed("incoming-uncommitted");
    colleague.commit("docs/shared.md", "theirs\n", "Change it");
    colleague.commit("docs/new.md", "new\n", "Add one");
    colleague.git(&["push", "-q", "origin", "main"]);
    scratch.git(&["fetch", "-q"]);
    fs::write(scratch.work.join("docs/shared.md"), "mine\n").unwrap();
    fs::write(scratch.work.join("docs/new.md"), "mine too\n").unwrap();
    fs::write(scratch.work.join("docs/quiet.md"), "only here\n").unwrap();

    let shared = git_incoming(vault).unwrap().shared.unwrap();
    let of = |path: &str| SharedDocument {
        path: path.to_string(),
        committed_here: false,
        uncommitted_here: true,
    };
    assert_eq!(shared, [of("docs/new.md"), of("docs/shared.md")]);
}

/// Pull has to bring the edit here into the document's new name, so its old name is what both share.
#[test]
fn a_document_renamed_there_and_edited_here_is_shared() {
    let (scratch, vault, colleague) = followed("incoming-renamed");
    colleague.git(&["mv", "docs/shared.md", "docs/named.md"]);
    colleague.git(&["commit", "-qm", "Rename it"]);
    colleague.git(&["push", "-q", "origin", "main"]);
    scratch.git(&["fetch", "-q"]);
    scratch.commit("docs/shared.md", "ours\n");
    let shared = git_incoming(vault).unwrap().shared.unwrap();
    assert_eq!(
        shared,
        [SharedDocument {
            path: "docs/shared.md".to_string(),
            committed_here: true,
            uncommitted_here: false,
        }]
    );
}

/// `FETCH_HEAD` is new after any fetch; only one that names the followed branch says how old the
/// answer about it is.
#[test]
fn the_last_check_is_the_last_fetch_of_the_followed_branch() {
    use std::time::{Duration, UNIX_EPOCH};
    let (scratch, vault, colleague) = followed("incoming-last-check");
    let checked = || git_incoming(vault.clone()).unwrap().last_check;
    let set_time = |file: &Path, seconds: u64| {
        let opened = fs::OpenOptions::new().write(true).open(file).unwrap();
        opened
            .set_modified(UNIX_EPOCH + Duration::from_secs(seconds))
            .unwrap();
    };
    assert_eq!(checked(), None, "a push is no check");
    colleague.git(&["push", "-q", "origin", "main:other", "main:main-2"]);
    scratch.git(&["fetch", "-q"]);
    let fetched = scratch.work.join(".git/FETCH_HEAD");
    set_time(&fetched, 1_700_000_000);
    assert_eq!(checked(), Some(1_700_000_000_000.0));

    scratch.git(&["fetch", "-q", "origin", "other", "main-2"]);
    assert_eq!(checked(), None, "only another branch was checked");

    // Another remote's `main` is another branch.
    let second = scratch.work.parent().unwrap().join("second.git");
    let second = second.to_string_lossy();
    colleague.git(&["clone", "-q", "--bare", ".", &second]);
    scratch.git(&["fetch", "-q", &second, "main"]);
    assert_eq!(checked(), None);

    // A linked worktree's fetch moves the same remote branch.
    let linked = scratch.work.parent().unwrap().join("linked");
    let linked = linked.to_string_lossy();
    scratch.git(&["worktree", "add", "-q", "--detach", &linked]);
    scratch.git(&["-C", &linked, "fetch", "-q", "origin", "main"]);
    set_time(
        &scratch.work.join(".git/worktrees/linked/FETCH_HEAD"),
        1_700_000_100,
    );
    assert_eq!(checked(), Some(1_700_000_100_000.0));
}

#[test]
fn an_address_compares_without_its_sign_in_and_ending() {
    for address in [
        "https://github.com/a/b.git",
        "https://mina:key@github.com/a/b/",
        "https://github.com/a/b",
    ] {
        assert_eq!(comparable_address(address), "github.com/a/b");
    }
    assert_eq!(
        comparable_address("git@github.com:a/b.git"),
        comparable_address("github.com:a/b")
    );
    assert_ne!(
        comparable_address("/srv/a@b/c.git"),
        comparable_address("/srv/b/c.git")
    );
}

/// The clone's fetch is not this repository's, and an empty `FETCH_HEAD` is a failed one.
#[test]
fn a_repository_that_follows_nothing_or_holds_no_commit_knows_nothing() {
    let scratch = Scratch::new("incoming-none");
    let alone = git_incoming(scratch.vault()).unwrap();
    assert_eq!(
        sent(&alone),
        json!({
            "upstream": null, "lastCheck": null, "total": null,
            "inFolder": null, "commits": [], "shared": null,
        })
    );

    let (scratch, vault, _colleague) = followed("incoming-no-commit");
    fs::write(scratch.work.join(".git/FETCH_HEAD"), "").unwrap();
    scratch.git(&["update-ref", "-d", "HEAD"]);
    let unborn = git_incoming(vault).unwrap();
    assert_eq!(unborn.upstream.as_deref(), Some("origin/main"));
    assert_eq!((unborn.total, unborn.last_check), (None, None));
    assert!(unborn.commits.is_empty() && unborn.shared.is_none());
}
