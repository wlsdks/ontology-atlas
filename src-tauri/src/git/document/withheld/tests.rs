use super::raw_diff::{DiffedFile, moved_names};
use super::{GuardedChange, LOGIN_FILES, READERS, came_from_secret, is_secret_name, read_together};
use crate::git::commits::{git_commit_diff, git_diff};
use crate::git::document::git_document_diff;
use crate::git::passages::git_passages;
use crate::git::test_support::Scratch;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::BTreeSet;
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

#[test]
fn only_a_name_that_says_secret_is_withheld() {
    for shown in [
        "a.md",
        "docs/.gitignore",
        ".editorconfig",
        ".codex/hooks.json",
        ".claude/agents/writer.md",
        ".obsidian/app.json",
        "docs/settings.xml",
        "notes.git/a.md",
    ] {
        assert!(!is_secret_name(shown), "{shown}");
    }
    for withheld in [
        ".env",
        "notes.git/.env",
        "notes.git/credentials/a.md",
        "credentials/.gitignore",
        ".mcp.json",
        ".cursor/mcp.json",
        ".codex/config.toml",
        ".docker/config.json",
        ".kube/Config",
        ".vault_pass",
        "vendor.git/config",
        "..\\.env",
    ] {
        assert!(is_secret_name(withheld), "{withheld}");
    }
}

#[test]
fn every_hidden_file_with_a_place_for_a_login_is_withheld() {
    let names = [
        ".mcp.json",
        ".claude.json",
        ".claude/settings.json",
        ".claude/settings.local.json",
        ".codex/config.toml",
        ".gemini/settings.json",
        ".docker/config.json",
        ".kube/config",
        ".config/gh/hosts.yml",
        ".yarnrc.yml",
        ".dev.vars",
        ".m2/settings.xml",
        ".gradle/gradle.properties",
        ".terraformrc",
        ".databrickscfg",
        ".my.cnf",
        ".secrets",
        ".secrets/production",
        ".vault-token",
        ".vault_pass",
        ".vault_pass.txt",
        ".git/config",
        ".git/FETCH_HEAD",
    ];
    let shown = |name: &&str| !is_secret_name(name) || !is_secret_name(&format!("app/{name}"));
    let shown: Vec<&str> = names.into_iter().filter(shown).collect();
    assert_eq!(shown, [""; 0]);
    let unnamed = |end: &&str| !names.iter().any(|name| name.to_lowercase().ends_with(end));
    let unnamed: Vec<&str> = LOGIN_FILES.into_iter().filter(unnamed).collect();
    assert_eq!(unnamed, [""; 0], "in the list and not here");
}

/// Past its limit Git pairs nothing and says nothing, so any new text could be the secret one.
#[test]
fn a_change_too_large_to_compare_withholds_every_new_text() {
    let file = |code: &str, name: String| DiffedFile {
        code: code.to_string(),
        old_mode: "100644".to_string(),
        old_id: "1".to_string(),
        new_id: "2".to_string(),
        names: vec![name],
    };
    let withheld = |count: usize, gone: &str| {
        let mut files = vec![file("D", gone.to_string()), file("M", "kept.md".into())];
        files.extend((1..count).map(|n| file("D", format!("old/{n}.md"))));
        files.extend((0..count).map(|n| file("A", format!("new/{n}.md"))));
        moved_names(&files, &BTreeSet::new()).len()
    };
    assert_eq!(withheld(1_001, ".env"), 1_002);
    assert_eq!(withheld(1_000, ".env"), 1);
    assert_eq!(withheld(1_001, "a.md"), 0);
}

/// Each answer is matched to its commit by place, so one lost would leave the last commits unasked.
#[test]
fn a_reader_that_stops_answers_for_all_it_was_given() {
    let items: Vec<usize> = (0..READERS * 3).collect();
    let read = read_together(&items, |item| {
        assert_ne!(*item, 4, "this reader stops");
        Ok(*item)
    });
    assert_eq!(read.len(), items.len());
    assert!(read[3..6].iter().all(Result::is_err));
    assert_eq!(read.last(), Some(&Ok(items.len() - 1)));
}

/// A history where text leaves secret names in every way Git can tell, and `free.md` beside them.
fn with_moves(name: &str) -> (Scratch, String) {
    let scratch = Scratch::new(name);
    let long = |word: &str| -> String {
        let line = |n| format!("{word} line {n} of a text long enough to be told apart\n");
        (0..30).map(line).collect()
    };
    let write = |file: &str, text: &str| fs::write(scratch.work.join(file), text).unwrap();
    let commit = || {
        scratch.git(&["add", "-f", "--all"]);
        scratch.git(&["commit", "-qm", "next"]);
    };
    for word in ["one", "two", "three", "four"] {
        write(&format!(".env.{word}"), &long(word));
    }
    for word in ["free", "over", "same", "grown"] {
        write(&format!("{word}.md"), &long(word));
    }
    commit();
    let from = scratch.git(&["rev-parse", "HEAD"]);
    // A new name, another one after it, and then a text of its own.
    scratch.git(&["mv", ".env.one", "first.md"]);
    commit();
    scratch.git(&["mv", "first.md", "second.md"]);
    commit();
    write("second.md", &long("other"));
    commit();
    // Over a file that was there, on a branch that is merged.
    scratch.git(&["checkout", "-q", "-b", "side"]);
    scratch.git(&["mv", "-f", ".env.two", "over.md"]);
    commit();
    scratch.git(&["checkout", "-q", "main"]);
    write("free.md", &format!("{}more\n", long("free")));
    commit();
    scratch.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    // The same bytes in a file that was there, and a few lines more than the secret had.
    scratch.git(&["mv", "-f", ".env.three", "same.md"]);
    write("grown.md", &format!("{}{}", long("grown"), long("four")));
    fs::remove_file(scratch.work.join(".env.four")).unwrap();
    commit();
    (scratch, from)
}

/// Backwards from one file or forwards from every secret, the same names are withheld.
#[test]
fn a_files_origin_is_the_one_that_following_every_secret_finds() {
    let (scratch, from) = with_moves("withheld-origin");
    let range = format!("{from}..HEAD");
    let mut followed = GuardedChange::default();
    followed.follow_secrets(&scratch.work, &range);
    let origin = |name: &str| came_from_secret(&scratch.work, &range, name);
    for moved in ["first.md", "second.md", "over.md", "same.md"] {
        assert!(followed.would_print(moved), "{moved}");
        assert_eq!(origin(moved), Some(true), "{moved}");
    }
    for name in ["free.md", "grown.md", "none.md"] {
        assert_eq!(origin(name), Some(followed.would_print(name)), "{name}");
    }
    assert_eq!(origin("free.md"), Some(false));
}

/// Only a file is read backwards; the files of a folder are followed from the secrets.
#[test]
fn a_folder_is_not_read_backwards() {
    let (scratch, from) = with_secret("withheld-origin-folder");
    fs::create_dir_all(scratch.work.join("docs")).unwrap();
    scratch.git(&["mv", ".env", "docs/notes.md"]);
    scratch.git(&["commit", "-qm", "move"]);
    let range = format!("{from}..HEAD");
    assert_eq!(came_from_secret(&scratch.work, &range, "docs"), None);
}
