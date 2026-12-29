//! What the reads of the Git screen leave out of a change, whole answers at a time. The rule is
//! `shown-changes`' own (`withheld.rs`).

use serde::Serialize;
use serde_json::{Value, json};
use std::fs;

use crate::PageIndexes;
use crate::document::git_document_diff;
use crate::repository_changes::{file_lines, repository_changes};
use git_history::commands::{git_commit_diff, git_diff};
use shown_changes::test_support::Scratch;

const SECRET: &str = "TOKEN=hunter2";

fn sent(answer: impl Serialize) -> Value {
    let sent = serde_json::to_value(answer).unwrap();
    assert!(!sent.to_string().contains("hunter2"), "{sent}");
    sent
}

/// A folder with a committed `.env` and `plain.md`; the commit's hash.
fn with_secret(name: &str) -> (Scratch, String) {
    let scratch = Scratch::new(name);
    fs::write(
        scratch.work.join(".env"),
        format!("{SECRET}\nPORT=1\nHOST=a\n"),
    )
    .unwrap();
    fs::write(scratch.work.join("plain.md"), "plain\n").unwrap();
    scratch.git(&["add", "-f", ".env", "plain.md"]);
    scratch.git(&["commit", "-qm", "both"]);
    let hash = scratch.git(&["rev-parse", "HEAD"]);
    (scratch, hash)
}

#[test]
fn a_commits_patch_names_a_secret_file_and_leaves_its_text_out() {
    let (scratch, hash) = with_secret("withheld-commit");
    let answer = sent(git_commit_diff(scratch.vault(), hash.clone()).unwrap());
    assert_eq!(answer["withheld"], json!([".env"]));
    assert!(answer["diff"].as_str().unwrap().contains("+plain"));

    let document = git_document_diff(scratch.vault(), ".env".into(), Some(hash), None);
    assert_eq!(sent(document.unwrap())["withheld"], "secretName");
}

#[test]
fn the_uncommitted_patch_names_a_secret_file_and_leaves_its_text_out() {
    let (scratch, _) = with_secret("withheld-tree");
    fs::write(scratch.work.join(".env"), format!("{SECRET}3\n")).unwrap();
    fs::write(scratch.work.join("plain.md"), "changed\n").unwrap();
    let answer = sent(git_diff(scratch.vault(), None).unwrap());
    assert_eq!(answer["withheld"], json!([".env"]));
    assert!(answer["diff"].as_str().unwrap().contains("+changed"));
    let document = git_document_diff(scratch.vault(), ".env".into(), None, None).unwrap();
    assert_eq!(sent(document)["withheld"], "secretName");
}

/// What no commit holds is read with other rules before the first commit, and nothing may be read
/// with them later.
#[test]
fn nothing_is_shown_where_the_last_commit_cannot_be_read() {
    let (scratch, _) = with_secret("withheld-no-head");
    fs::rename(scratch.work.join(".env"), scratch.work.join("notes.md")).unwrap();
    let lines = || {
        let asked = serde_json::from_value(json!([{ "path": "notes.md" }])).unwrap();
        let open = ["notes.md".to_string()];
        file_lines(
            &scratch.vault(),
            None,
            asked,
            &open,
            &PageIndexes::default(),
        )
    };
    assert_eq!(sent(lines().unwrap())[0]["content"]["why"], "secret");
    fs::write(scratch.work.join(".git/refs/heads/main"), "no commit\n").unwrap();
    assert!(lines().is_err());
    assert!(git_diff(scratch.vault(), None).is_err());
    assert!(repository_changes(&scratch.vault(), &PageIndexes::default()).is_err());
}

/// Its new name says nothing, and its patch would show the old file's lines.
#[test]
fn a_file_renamed_from_a_secret_name_is_withheld_under_both() {
    let (scratch, _) = with_secret("withheld-rename");
    scratch.git(&["mv", ".env", "notes.md"]);
    let tree = sent(git_diff(scratch.vault(), None).unwrap());
    assert_eq!(tree["withheld"], json!([".env", "notes.md"]));
    let document = |source: Option<String>, previous: Option<&str>| {
        let previous = previous.map(str::to_string);
        sent(git_document_diff(scratch.vault(), "notes.md".into(), source, previous).unwrap())
    };
    assert_eq!(document(None, None)["withheld"], "secretName");
    assert_eq!(document(None, Some(".env"))["withheld"], "secretName");

    scratch.git(&["commit", "-qm", "rename"]);
    let hash = scratch.git(&["rev-parse", "HEAD"]);
    let commit = sent(git_commit_diff(scratch.vault(), hash.clone()).unwrap());
    assert_eq!(commit["withheld"], json!([".env", "notes.md"]));
    assert_eq!(document(Some(hash), None)["withheld"], "secretName");
}

/// The folder's own diff shows such a file as new, and names nothing it came from.
#[test]
fn a_secret_file_moved_in_from_outside_the_folder_is_withheld() {
    let (scratch, _) = with_secret("withheld-moved-in");
    let vault = scratch.work.join("docs");
    fs::create_dir_all(&vault).unwrap();
    let vault = vault.to_string_lossy().into_owned();
    let path = "docs/notes.md";
    let document = |source: Option<String>| {
        sent(git_document_diff(vault.clone(), path.into(), source, None).unwrap())
    };
    scratch.git(&["mv", ".env", path]);
    let tree = sent(git_diff(vault.clone(), None).unwrap());
    assert_eq!(tree["withheld"], json!([path]));
    assert_eq!(document(None)["withheld"], "secretName");

    scratch.git(&["commit", "-qm", "move"]);
    let hash = scratch.git(&["rev-parse", "HEAD"]);
    let commit = sent(git_commit_diff(vault.clone(), hash.clone()).unwrap());
    assert_eq!(commit["withheld"], json!([path]));
    assert_eq!(document(Some(hash))["withheld"], "secretName");
}

#[cfg(unix)]
#[test]
fn an_untracked_link_is_named_and_not_followed() {
    let scratch = Scratch::new("withheld-link");
    let vault = scratch.work.join("docs");
    fs::create_dir_all(&vault).unwrap();
    let outside = scratch.work.join("outside.txt");
    fs::write(&outside, SECRET).unwrap();
    std::os::unix::fs::symlink(&outside, vault.join("link.md")).unwrap();
    let answer = git_document_diff(
        vault.to_string_lossy().into_owned(),
        "docs/link.md".into(),
        None,
        None,
    );
    let answer = sent(answer.unwrap());
    assert_eq!(
        (&answer["withheld"], &answer["untracked"]),
        (&json!("notAFile"), &json!(true))
    );
}

/// The code reader keeps every dotfile it does not know closed. A person reading their own change
/// is shown it, unless its name says it holds a login.
#[test]
fn a_hidden_file_that_is_no_secret_keeps_its_patch() {
    let paths = [
        ".github/ISSUE_TEMPLATE/bug.md",
        ".gitignore",
        ".husky/pre-commit",
        ".prettierrc",
        ".vscode/settings.json",
    ];
    let scratch = Scratch::new("withheld-hidden");
    let write = |text: &str| {
        for path in paths {
            let file = scratch.work.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        }
    };
    write("one\n");
    scratch.git(&["add", "-f", "--all"]);
    scratch.git(&["commit", "-qm", "one"]);
    write("one\ntwo\n");
    let all_shown = |answer: Value| {
        assert_eq!(answer["withheld"], json!([]));
        let shown = answer["diff"].as_str().unwrap().matches("+two").count();
        assert_eq!(shown, paths.len());
    };
    let document_shown = |source: Option<&str>| {
        for path in paths {
            let source = source.map(str::to_string);
            let answer = git_document_diff(scratch.vault(), path.into(), source, None).unwrap();
            let answer = sent(answer);
            assert_eq!(answer["withheld"], Value::Null, "{path}");
            assert!(answer["diff"].as_str().unwrap().contains("+two"), "{path}");
        }
    };
    all_shown(sent(git_diff(scratch.vault(), None).unwrap()));
    document_shown(None);
    scratch.git(&["commit", "-qam", "two"]);
    let hash = scratch.git(&["rev-parse", "HEAD"]);
    all_shown(sent(
        git_commit_diff(scratch.vault(), hash.clone()).unwrap(),
    ));
    document_shown(Some(&hash));
}
