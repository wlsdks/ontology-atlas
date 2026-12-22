use std::fs;

use super::*;
use crate::git::changes::file_time;
use crate::git::document::{RestoreOver, git_restore_file};
use crate::git::test_support::Scratch;

fn before(scratch: &Scratch, path: &str, commit: &str) -> GitTextBefore {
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
        let GitTextBefore::Text(found) = answer else {
            panic!("{answer:?}");
        };
        assert_eq!(
            (found.text.as_str(), &found.source, found.path.as_str()),
            (text, parent, "shared.md")
        );
    }

    // A later commit's words leave with the restore, and the answer shows them.
    scratch.commit("shared.md", "top of main\n\nmiddle\n\nend of all\n");
    let GitTextBefore::Text(found) = before(&scratch, "shared.md", &merge) else {
        panic!("the merge has a text before it");
    };
    let sent = serde_json::to_value(before(&scratch, "shared.md", &merge)).unwrap();
    assert_eq!(sent["state"], "text");
    let leaving = &sent["replaces"];
    assert_eq!(leaving["places"], 1);
    assert_eq!(
        leaving["passages"][0]["segments"],
        serde_json::json!([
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

#[test]
fn a_document_the_parent_lacks_has_nothing_before() {
    let scratch = Scratch::new("before-new");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        before(&scratch, "one.md", &first),
        GitTextBefore::NothingBefore
    );
    scratch.commit("two.md", "two");
    let second = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        before(&scratch, "two.md", &second),
        GitTextBefore::NothingBefore
    );
    assert_eq!(
        serde_json::to_value(GitTextBefore::NothingBefore).unwrap(),
        serde_json::json!({ "state": "nothingBefore" })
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
        GitTextBefore::NothingBefore,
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
        GitTextBefore::UnderOldName {
            text: text.to_string(),
            old_path: "order.md".to_string(),
        }
    );
    // Renamed by a later commit.
    assert!(matches!(
        before(&scratch, "order.md", &edit),
        GitTextBefore::UnderOldName { .. }
    ));
    // Deleted since, and nothing carries its identity: the restore may bring it back.
    fs::remove_file(scratch.work.join("purchase.md")).unwrap();
    assert!(matches!(
        before(&scratch, "order.md", &edit),
        GitTextBefore::Text(_)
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
        assert_eq!(before(&scratch, path, &rename), GitTextBefore::SecretName);
    }
}
