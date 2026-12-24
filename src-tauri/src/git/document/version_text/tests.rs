use std::fs;

use super::*;
use crate::git::changes::file_time;
use crate::git::document::RestoreOver;
use crate::git::test_support::Scratch;
use crate::git::test_support::presses::git_restore_file;
use serde_json::{Value, json};

fn before(scratch: &Scratch, path: &str, commit: &str) -> GitVersionText {
    git_text_before(scratch.vault(), path.to_string(), commit.to_string()).unwrap()
}

/// Two branches changed the same document and were merged. The row under a side commit is another
/// branch's commit with another text; what stood before the change is its own parent's.
#[test]
fn the_text_before_is_the_commits_own_parents_and_the_restore_writes_exactly_it() {
    let scratch = Scratch::new("before-two-branches");
    let head = || scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("shared.md", "top\n\nmiddle\n\nend\n");
    let base = head();
    scratch.git(&["switch", "-q", "-c", "side"]);
    scratch.commit("shared.md", "top\n\nmiddle\n\nend of side\n");
    let side = head();
    scratch.git(&["switch", "-q", "main"]);
    scratch.commit("shared.md", "top of main\n\nmiddle\n\nend\n");
    let main = head();
    scratch.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);
    let merge = head();

    for (commit, parent, text) in [
        (&side, &base, "top\n\nmiddle\n\nend\n"),
        (&main, &base, "top\n\nmiddle\n\nend\n"),
        (&merge, &main, "top of main\n\nmiddle\n\nend\n"),
    ] {
        let answer = before(&scratch, "shared.md", commit);
        let GitVersionText::Text(found) = answer else {
            panic!("{answer:?}");
        };
        assert_eq!(
            (found.text.as_str(), &found.source, found.path.as_str()),
            (text, parent, "shared.md")
        );
    }

    // A later commit's words leave with the restore, and the answer shows them.
    scratch.commit("shared.md", "top of main\n\nmiddle\n\nend of all\n");
    let GitVersionText::Text(found) = before(&scratch, "shared.md", &merge) else {
        panic!("the merge has a text before it");
    };
    let sent = serde_json::to_value(before(&scratch, "shared.md", &merge)).unwrap();
    assert_eq!(sent["state"], "text");
    assert_eq!(sent["uncommitted"]["places"], 0);
    let committed = &sent["committed"];
    assert_eq!(committed["places"], 1);
    assert_eq!(
        committed["passages"][0]["segments"],
        json!([
            { "kind": "kept", "text": "end" },
            { "kind": "removed", "text": " of all" },
        ])
    );
    let over = RestoreOver::ReadAt(found.read_at.unwrap());
    let text = found.text;
    git_restore_file(scratch.vault(), found.path, found.source, over).unwrap();
    let written = fs::read_to_string(scratch.work.join("shared.md")).unwrap();
    assert_eq!(written, text);
}

fn at(scratch: &Scratch, path: &str, commit: &str) -> GitVersionText {
    git_text_at(scratch.vault(), path.to_string(), commit.to_string()).unwrap()
}

fn sent(answer: &GitVersionText) -> Value {
    let sent = serde_json::to_value(answer).unwrap();
    assert!(!sent.to_string().contains("hunter2"), "{sent}");
    sent
}

fn subjects(answer: &Value) -> Vec<&str> {
    let commits = answer["leaving"]["commits"].as_array().unwrap();
    commits
        .iter()
        .map(|commit| commit["subject"].as_str().unwrap())
        .collect()
}

/// The row under a version in the list can be another branch's commit, whose change stays.
#[test]
fn the_leaving_commits_are_those_the_restored_text_lacks() {
    let scratch = Scratch::new("version-leaving");
    let head = || scratch.git(&["rev-parse", "HEAD"]);
    let write = |text: &str, subject: &str| {
        fs::write(scratch.work.join("shared.md"), text).unwrap();
        scratch.git(&["add", "shared.md"]);
        scratch.git(&["commit", "-qm", subject]);
        head()
    };
    let base = write("top\n\nmiddle\n\nend\n", "base");
    scratch.git(&["switch", "-q", "-c", "side"]);
    let side = write("top\n\nmiddle\n\nend of side\n", "side");
    scratch.git(&["switch", "-q", "main"]);
    let main = write("top of main\n\nmiddle\n\nend\n", "main");
    scratch.git(&["merge", "-q", "--no-ff", "-m", "clean merge", "side"]);
    let merge = head();
    scratch.commit("elsewhere.md", "another document");

    let of = |answer: GitVersionText| {
        let answer = sent(&answer);
        let mut named: Vec<String> = subjects(&answer).iter().map(|s| (*s).into()).collect();
        named.sort();
        (named, answer["leaving"]["total"].as_u64().unwrap())
    };
    let named = |subjects: &[&str]| {
        subjects
            .iter()
            .map(|s| (*s).to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(of(at(&scratch, "shared.md", &side)), (named(&["main"]), 1));
    assert_eq!(of(at(&scratch, "shared.md", &main)), (named(&["side"]), 1));
    assert_eq!(
        of(before(&scratch, "shared.md", &merge)),
        (named(&["side"]), 1)
    );
    // The clean merge wrote no word of its own.
    assert_eq!(
        of(at(&scratch, "shared.md", &base)),
        (named(&["main", "side"]), 2)
    );
    for now in [merge.as_str(), "HEAD"] {
        assert_eq!(of(at(&scratch, "shared.md", now)), (named(&[]), 0));
    }

    // A merge settled by hand wrote words of its own.
    scratch.git(&["switch", "-q", "-c", "other"]);
    write("top of other\n\nmiddle\n\nend of side\n", "other");
    scratch.git(&["switch", "-q", "main"]);
    write("top again\n\nmiddle\n\nend of side\n", "again");
    let conflict = std::process::Command::new("git")
        .args(["merge", "-q", "other"])
        .current_dir(&scratch.work)
        .output()
        .unwrap();
    assert!(!conflict.status.success());
    write("top of both\n\nmiddle\n\nend of side\n", "settled by hand");
    let answer = sent(&at(&scratch, "shared.md", &merge));
    assert_eq!(answer["leaving"]["total"], 3);
    assert_eq!(subjects(&answer)[0], "settled by hand");
    let all = sent(&at(&scratch, "shared.md", &base));
    assert_eq!(all["leaving"]["total"], 5);
    assert_eq!(subjects(&all).len(), MAX_LEAVING);
}

/// What no commit holds is told apart from what later commits wrote.
#[test]
fn a_restore_over_uncommitted_words_answers_both_apart() {
    let scratch = Scratch::new("version-both");
    scratch.commit("order.md", "one\n\ntwo\n");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("order.md", "one later\n\ntwo\n");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    fs::write(scratch.work.join("order.md"), "one later\n\ntwo by hand\n").unwrap();
    let removed = |text: &str, kept: &str| json!([{ "kind": "kept", "text": kept }, { "kind": "removed", "text": text }]);
    let answer = sent(&at(&scratch, "order.md", &first));
    assert_eq!(answer["text"], "one\n\ntwo\n");
    assert_eq!(answer["source"], first.as_str());
    assert_eq!(
        answer["committed"]["passages"][0]["segments"],
        removed(" later", "one")
    );
    assert_eq!(
        answer["uncommitted"]["passages"][0]["segments"],
        removed(" by hand", "two")
    );
    assert_eq!(
        (
            &answer["committed"]["places"],
            &answer["uncommitted"]["places"]
        ),
        (&json!(1), &json!(1))
    );

    let discard = sent(&at(&scratch, "order.md", "HEAD"));
    assert_eq!(discard["source"], head.as_str());
    assert_eq!(
        (
            &discard["committed"]["places"],
            &discard["uncommitted"]["places"]
        ),
        (&json!(0), &json!(1))
    );

    // With the file gone its committed words come back.
    fs::remove_file(scratch.work.join("order.md")).unwrap();
    let deleted = sent(&at(&scratch, "order.md", "HEAD"));
    assert_eq!(deleted["readAt"], Value::Null);
    assert_eq!(
        deleted["uncommitted"]["words"],
        json!({ "added": 3, "removed": 0 })
    );
}

#[test]
fn a_version_that_is_not_there_says_so() {
    let scratch = Scratch::new("version-absent");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("late.md", "late");
    scratch.git(&["rm", "-q", "one.md"]);
    scratch.git(&["commit", "-qm", "gone"]);
    for (path, commit) in [("late.md", first.as_str()), ("one.md", "HEAD")] {
        assert_eq!(at(&scratch, path, commit), GitVersionText::NotThere);
    }
    fs::write(scratch.work.join("new.md"), "untracked").unwrap();
    assert_eq!(at(&scratch, "new.md", "HEAD"), GitVersionText::NotThere);
    for (path, commit, code) in [
        ("../one.md", "HEAD", "restore-path-invalid"),
        ("one.md", "main", "restore-source-invalid"),
        ("one.md", "abcdef0123", "restore-source-missing"),
    ] {
        let refused = git_text_at(scratch.vault(), path.into(), commit.into()).unwrap_err();
        assert!(refused.starts_with(code), "{refused}");
    }
}

#[test]
fn a_document_the_parent_lacks_has_nothing_before() {
    let scratch = Scratch::new("before-new");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        before(&scratch, "one.md", &first),
        GitVersionText::NothingBefore
    );
    scratch.commit("two.md", "two");
    let second = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        before(&scratch, "two.md", &second),
        GitVersionText::NothingBefore
    );
    assert_eq!(
        serde_json::to_value(GitVersionText::NothingBefore).unwrap(),
        json!({ "state": "nothingBefore" })
    );
    // `one.md` is not among what the second commit changed.
    let unchanged = git_text_before(scratch.vault(), "one.md".into(), second).unwrap_err();
    assert!(
        unchanged.starts_with("restore-source-missing"),
        "{unchanged}"
    );
    let outside = git_text_before(scratch.vault(), "../one.md".into(), first.clone()).unwrap_err();
    assert!(outside.starts_with("restore-path-invalid"), "{outside}");
    fs::write(scratch.work.join(".git/shallow"), format!("{first}\n")).unwrap();
    assert_eq!(
        before(&scratch, "one.md", &first),
        GitVersionText::NothingBefore,
        "a first commit stays one in a shallow clone"
    );
}

/// Whichever commit renamed it, a restore under the old name would leave two documents with one
/// identity, and the restore itself does not refuse it.
#[test]
fn a_renamed_document_gives_its_text_and_offers_no_restore() {
    let scratch = Scratch::new("before-renamed");
    let text = "---\nuid: u-7\n---\nHow an order is paid.\n";
    scratch.commit("order.md", "---\nuid: u-7\n---\nHow an order is placed.\n");
    scratch.commit("order.md", text);
    let edit = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["mv", "order.md", "purchase.md"]);
    scratch.git(&["commit", "-qm", "rename"]);
    let rename = scratch.git(&["rev-parse", "HEAD"]);

    assert_eq!(
        before(&scratch, "purchase.md", &rename),
        GitVersionText::UnderOldName {
            text: text.to_string(),
            old_path: "order.md".to_string(),
        }
    );
    // Renamed by a later commit.
    assert!(matches!(
        before(&scratch, "order.md", &edit),
        GitVersionText::UnderOldName { .. }
    ));
    // Deleted since, and nothing carries its identity: the restore may bring it back.
    fs::remove_file(scratch.work.join("purchase.md")).unwrap();
    assert!(matches!(
        before(&scratch, "order.md", &edit),
        GitVersionText::Text(_)
    ));
    assert_eq!(file_time(&scratch.work.join("order.md")), None);
}

#[test]
fn a_secret_name_is_not_read_before_or_after_a_rename() {
    let scratch = Scratch::new("before-secret");
    fs::create_dir_all(scratch.work.join("credentials")).unwrap();
    scratch.commit(
        "credentials/a.md",
        "hunter2 opens every one of the servers\n",
    );
    scratch.git(&["mv", "credentials/a.md", "a.md"]);
    scratch.git(&["commit", "-qm", "rename"]);
    let rename = scratch.git(&["rev-parse", "HEAD"]);
    for path in ["a.md", "credentials/a.md"] {
        assert_eq!(before(&scratch, path, &rename), GitVersionText::SecretName);
    }
    let parent = scratch.git(&["rev-parse", "HEAD~1"]);
    for (path, commit) in [
        ("a.md", rename.as_str()),
        ("a.md", "HEAD"),
        ("credentials/a.md", &parent),
    ] {
        assert_eq!(at(&scratch, path, commit), GitVersionText::SecretName);
    }
}

/// The version asked for is an ordinary document; `HEAD` or the file holds a secret's text.
#[test]
fn a_secret_renamed_over_a_document_is_in_neither_change() {
    let scratch = Scratch::new("version-secret-now");
    fs::create_dir_all(scratch.work.join("credentials")).unwrap();
    scratch.commit("a.md", "an ordinary note\n");
    let note = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit(
        "credentials/a.md",
        "hunter2 opens every one of the servers\n",
    );
    scratch.git(&["rm", "-q", "a.md"]);
    scratch.git(&["commit", "-qm", "gone"]);
    scratch.git(&["mv", "credentials/a.md", "a.md"]);
    let uncommitted = sent(&at(&scratch, "a.md", &note));
    assert_eq!(uncommitted["text"], "an ordinary note\n");
    assert_eq!(uncommitted["uncommitted"], Value::Null);
    assert_eq!(uncommitted["committed"]["places"], 1);

    scratch.git(&["commit", "-qm", "rename"]);
    let committed = sent(&at(&scratch, "a.md", &note));
    assert_eq!(
        (&committed["committed"], &committed["uncommitted"]),
        (&Value::Null, &Value::Null)
    );
}

#[cfg(unix)]
#[test]
fn a_link_is_followed_neither_at_a_commit_nor_on_disk() {
    let scratch = Scratch::new("version-link");
    let outside = scratch.work.with_file_name("outside.md");
    fs::write(&outside, "hunter2\n").unwrap();
    let link = scratch.work.join("a.md");
    scratch.commit("a.md", "an ordinary note\n");
    let note = scratch.git(&["rev-parse", "HEAD"]);
    fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink(&outside, &link).unwrap();
    let answer = sent(&at(&scratch, "a.md", &note));
    assert_eq!(answer["uncommitted"], Value::Null);
    assert_eq!(answer["committed"]["places"], 0);

    scratch.git(&["add", "a.md"]);
    scratch.git(&["commit", "-qm", "link"]);
    assert_eq!(at(&scratch, "a.md", "HEAD"), GitVersionText::Unreadable);
    let answer = sent(&at(&scratch, "a.md", &note));
    assert_eq!(
        (&answer["committed"], &answer["uncommitted"]),
        (&Value::Null, &Value::Null)
    );
}

/// The ruling this module's comment states: only the change that moved it is guarded.
#[test]
fn a_moved_secret_is_an_ordinary_document_in_later_commits() {
    let scratch = Scratch::new("version-after-rename");
    fs::create_dir_all(scratch.work.join("credentials")).unwrap();
    scratch.commit("credentials/a.md", "hunter2 opens the server\n");
    scratch.git(&["mv", "credentials/a.md", "a.md"]);
    scratch.git(&["commit", "-qm", "rename"]);
    assert_eq!(at(&scratch, "a.md", "HEAD"), GitVersionText::SecretName);
    scratch.commit("a.md", "it opens the server\n");
    let edit = scratch.git(&["rev-parse", "HEAD"]);
    let earlier = serde_json::to_value(before(&scratch, "a.md", &edit)).unwrap();
    assert_eq!(earlier["text"], "hunter2 opens the server\n");
}

/// Its commit changed more text than one read may hold.
#[test]
fn a_document_in_a_huge_commit_has_its_text_before() {
    let scratch = Scratch::new("before-huge");
    let commit = |word: &str| {
        let text = format!("{word} ").repeat(80_000);
        for n in 0..45 {
            fs::write(scratch.work.join(format!("d{n:02}.md")), &text).unwrap();
        }
        scratch.git(&["add", "--all"]);
        scratch.git(&["commit", "-qm", word]);
    };
    commit("alpha");
    commit("gamma");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let answer = sent(&before(&scratch, "d44.md", &head));
    assert_eq!(answer["state"], "text");
    assert!(answer["text"].as_str().unwrap().starts_with("alpha"));
}

/// A uid in prose is a mention. One in another document's front matter is the document's own.
#[test]
fn only_a_document_that_declares_the_uid_carries_the_identity() {
    let scratch = Scratch::new("version-uid");
    scratch.commit("a.md", "---\nuid: u-abc-1\n---\nA thing.\n");
    scratch.commit("log.md", "The map holds u-abc-1 and more.\n");
    fs::remove_file(scratch.work.join("a.md")).unwrap();
    assert!(matches!(
        at(&scratch, "a.md", "HEAD"),
        GitVersionText::Text(_)
    ));

    for (name, carries) in [
        ("uid", "---\nuid: u-abc-1\n---\nA thing.\n"),
        (
            "merged",
            "---\nuid: u-2\nmerged_uids: [u-abc-1]\n---\nTwo things.\n",
        ),
    ] {
        fs::write(scratch.work.join("kept.md"), carries).unwrap();
        for [key, value] in [
            ["submodule.recurse", "false"],
            ["submodule.recurse", "true"],
            ["color.ui", "always"],
        ] {
            scratch.git(&["config", key, value]);
            let answer = at(&scratch, "a.md", "HEAD");
            assert!(
                matches!(answer, GitVersionText::UnderOldName { .. }),
                "{name}, {key}={value}"
            );
        }
    }
}

/// The text shown is the one `HEAD` holds again, so nothing leaves with it.
#[test]
fn a_reverted_change_leaves_nothing() {
    let scratch = Scratch::new("version-reverted");
    scratch.commit("a.md", "one\n");
    let one = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("a.md", "two\n");
    scratch.git(&["revert", "--no-edit", "HEAD"]);
    let answer = sent(&at(&scratch, "a.md", &one));
    assert_eq!(answer["committed"]["places"], 0);
    assert_eq!(answer["leaving"], json!({ "commits": [], "total": 0 }));
}

#[test]
fn a_clean_file_with_windows_line_breaks_has_no_uncommitted_change() {
    let scratch = Scratch::new("version-crlf");
    scratch.commit("a.md", "# T\n\n- one\n- two\n");
    scratch.git(&["config", "core.autocrlf", "true"]);
    fs::remove_file(scratch.work.join("a.md")).unwrap();
    scratch.git(&["checkout", "--", "a.md"]);
    let on_disk = fs::read_to_string(scratch.work.join("a.md")).unwrap();
    assert!(on_disk.contains("\r\n"));
    let answer = sent(&at(&scratch, "a.md", "HEAD"));
    assert_eq!(answer["uncommitted"]["unseenChange"], false);
}

/// Git's second hash writes a commit's name with 64 digits.
#[test]
fn a_commit_named_by_a_long_hash_is_read() {
    let folder = crate::test_folder::TestFolder::new("version-sha256");
    let git = |args: &[&str]| {
        let identity = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
        let out = std::process::Command::new("git")
            .args(identity)
            .args(["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"])
            .args(args)
            .current_dir(&*folder)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}");
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    git(&["init", "-q", "--object-format=sha256"]);
    fs::write(folder.join("a.md"), "one\n").unwrap();
    git(&["add", "a.md"]);
    git(&["commit", "-qm", "first"]);
    let head = git(&["rev-parse", "HEAD"]);
    assert_eq!(head.len(), 64);
    let vault = folder.to_string_lossy().into_owned();
    let answer = sent(&git_text_at(vault, "a.md".into(), head).unwrap());
    assert_eq!(answer["text"], "one\n");
}

/// A search that did not run is no answer, and no restore may be offered on it.
#[test]
fn a_search_for_the_identity_that_fails_is_an_error() {
    let scratch = Scratch::new("version-search-fails");
    let mut folder = Folder::open(&scratch.vault()).unwrap();
    let text = "---\nuid: u-abc-1\n---\nA thing.\n";
    assert_eq!(folder.holds_identity_of(text), Ok(false));
    folder.vault_spec = "../outside".to_string();
    let error = folder.holds_identity_of(text).unwrap_err();
    assert!(error.starts_with("git-command-failed"), "{error}");
}
