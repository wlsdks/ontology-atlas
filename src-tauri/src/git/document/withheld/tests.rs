use crate::git::commits::{git_commit_diff, git_diff};
use crate::git::document::git_document_diff;
use crate::git::passages::git_passages;
use crate::git::test_support::Scratch;
use serde::Serialize;
use serde_json::{Value, json};
use std::fs;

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
    let passages = |commit: Option<String>| {
        let answer = sent(git_passages(vault.clone(), commit).unwrap());
        assert_eq!(answer["documents"][0]["path"], path);
        assert_eq!(answer["documents"][0]["content"], "secretName");
        assert!(!answer.to_string().contains(".env"), "{answer}");
    };
    scratch.git(&["mv", ".env", path]);
    let tree = sent(git_diff(vault.clone(), None).unwrap());
    assert_eq!(tree["withheld"], json!([path]));
    assert_eq!(document(None)["withheld"], "secretName");
    passages(None);

    scratch.git(&["commit", "-qm", "move"]);
    let hash = scratch.git(&["rev-parse", "HEAD"]);
    let commit = sent(git_commit_diff(vault.clone(), hash.clone()).unwrap());
    assert_eq!(commit["withheld"], json!([path]));
    assert_eq!(document(Some(hash.clone()))["withheld"], "secretName");
    passages(Some(hash));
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

/// Git lists a dotfile that holds no secret, and its change stays readable.
#[test]
fn an_ignore_file_keeps_its_patch() {
    let scratch = Scratch::new("withheld-ignore-file");
    scratch.commit(".gitignore", "one\n");
    fs::write(scratch.work.join(".gitignore"), "one\ntwo\n").unwrap();
    let answer = git_diff(scratch.vault(), None).unwrap();
    let answer = serde_json::to_value(answer).unwrap();
    assert!(answer["diff"].as_str().unwrap().contains("+two"));
    assert_eq!(answer["withheld"], json!([]));
}
