use std::fs;

use serde_json::{Value, json};

use super::*;
use crate::PageIndexes;
use crate::repository_files::test_support::{Planted, numbered};

#[cfg(target_os = "macos")]
mod kept;
mod lines;
#[cfg(target_os = "macos")]
mod recorded;

fn changes_of(vault: &str) -> Value {
    let answer = repository_changes(vault, &PageIndexes::default()).expect("the read goes well");
    serde_json::to_value(answer).unwrap()
}

impl Planted {
    fn changes(&self) -> Value {
        changes_of(&self.vault())
    }

    fn row(&self, path: &str) -> Value {
        let changes = self.changes();
        let rows = changes["rows"].as_array().unwrap();
        let found: Vec<&Value> = rows.iter().filter(|row| row["path"] == path).collect();
        assert_eq!(found.len(), 1, "rows of {path} in {:?}", paths(&changes));
        found[0].clone()
    }

    fn lines(&self, commit: Option<&str>, paths: &[&str], open: &[&str]) -> Value {
        let files = paths.iter().map(|path| FileAsked {
            path: (*path).to_string(),
        });
        let open: &[String] = &open
            .iter()
            .map(|path| (*path).to_string())
            .collect::<Vec<_>>();
        let commit = commit.map(str::to_string);
        let answer = file_lines(
            &self.vault(),
            commit,
            files.collect(),
            open,
            &PageIndexes::default(),
        );
        serde_json::to_value(answer.expect("the read goes well")).unwrap()
    }
}

fn paths(changes: &Value) -> Vec<&str> {
    let rows = changes["rows"].as_array().unwrap();
    rows.iter()
        .map(|row| row["path"].as_str().unwrap())
        .collect()
}

/// The fields `names` of `row`.
fn of(row: &Value, names: &[&str]) -> Value {
    names.iter().map(|name| row[name].clone()).collect()
}

#[test]
fn conflicts_come_first_then_documents_then_folders_and_the_top_last() {
    let planted = Planted::unborn("changes-order");
    planted.two_sides("src/z.txt");
    planted.tries(&["merge", "--squash", "side"]);
    for path in [
        "a.txt",
        "z.md",
        "map/b.md",
        "map/a/c.md",
        "map/notes.txt",
        "map/.hidden/d.md",
        "lib/a.txt",
        "lib/deep/a.txt",
        ".github/ISSUE.md",
    ] {
        planted.write(path, "text\n");
    }
    let map = planted.work.join("map");
    let changes = changes_of(&map.to_string_lossy());
    assert_eq!(
        paths(&changes),
        [
            "src/z.txt",
            "map/b.md",
            "map/a/c.md",
            ".github/ISSUE.md",
            "lib/a.txt",
            "lib/deep/a.txt",
            "map/notes.txt",
            "map/.hidden/d.md",
            "a.txt",
            "z.md",
        ]
    );
    let rows = changes["rows"].as_array().unwrap();
    let documents = rows.iter().filter(|row| !row["document"].is_null());
    assert_eq!(documents.count(), 2);
}

#[test]
fn a_folder_stands_before_its_subfolders_and_no_other_folder_between_them() {
    let planted = Planted::new("changes-folders", &[("a.txt", "1\n")]);
    for path in ["src-tauri/c.rs", "src/app/b.ts", "src/z.ts", "src/a.ts"] {
        planted.write(path, "1\n");
    }
    let sorted = ["src/a.ts", "src/z.ts", "src/app/b.ts", "src-tauri/c.rs"];
    assert_eq!(paths(&planted.changes()), sorted);
}

#[test]
fn staged_files_alone_start_ticked_once_there_are_any() {
    let planted = Planted::new("changes-ticks", &[("a.txt", "1\n"), ("b.txt", "1\n")]);
    planted.write("a.txt", "2\n");
    planted.write("b.txt", "2\n");
    let ticks = || ["a.txt", "b.txt"].map(|path| planted.row(path)["startsTicked"] == true);
    assert_eq!(ticks(), [true, true]);
    planted.git(&["add", "a.txt"]);
    assert_eq!(ticks(), [true, false]);
    planted.write("a.txt", "3\n");
    assert_eq!(ticks(), [false, false], "one part of it is staged");
    let row = planted.row("a.txt");
    let told = of(&row, &["staged", "leftOut", "noTick"]);
    assert_eq!(told, json!(["partly", "partlyStaged", null]));
}

/// A size, a count or a kind read from its content would each say something of it.
#[test]
fn a_secret_name_is_named_and_nothing_of_its_content_is() {
    let planted = Planted::new("changes-secret", &[(".env", "A=1\n"), ("a.txt", "1\n")]);
    let fields = [
        "kind", "added", "removed", "bytes", "document", "folded", "leftOut",
    ];
    let nothing = json!(["text", null, null, null, null, false, "secret"]);
    let texts = [numbered(1_200), "\0binary".to_string(), String::new()];
    for text in texts {
        planted.write(".env", &text);
        planted.write("new/.env", &text);
        for path in [".env", "new/.env"] {
            let row = planted.row(path);
            assert_eq!(of(&row, &fields), nothing, "{path}");
            assert_eq!(row["startsTicked"], false);
        }
    }
    planted.git(&["add", "-f", ".env"]);
    assert_eq!(planted.row(".env")["startsTicked"], false, "staged too");
}

#[test]
fn a_file_with_a_secret_files_text_is_withheld_in_that_change_and_shown_in_the_next() {
    let planted = Planted::new("changes-renamed-secret", &[(".env", "TOKEN=1\nB=2\nC=3\n")]);
    planted.git(&["mv", ".env", "settings.txt"]);
    planted.write("settings.txt", "TOKEN=1\nB=2\nC=4\n");
    let row = planted.row("settings.txt");
    let told = of(&row, &["added", "bytes", "leftOut", "startsTicked"]);
    assert_eq!(told, json!([null, null, "secret", false]));
    let lines = planted.lines(None, &["settings.txt"], &["settings.txt"]);
    assert_eq!(
        lines[0]["content"],
        json!({ "form": "none", "why": "secret" })
    );
    let commit = planted.commit_all("renamed");
    let past = planted.lines(Some(&commit), &["settings.txt"], &[]);
    assert_eq!(past[0]["content"]["why"], "secret");
    planted.write("settings.txt", "TOKEN=1\nB=2\nC=5\n");
    let row = planted.row("settings.txt");
    let told = of(&row, &["added", "removed", "leftOut", "startsTicked"]);
    assert_eq!(told, json!([1, 1, null, true]));
}

#[test]
fn a_secret_written_out_under_a_plain_name_is_hidden_in_its_line_alone() {
    let planted = Planted::new("changes-written-out", &[("notes.txt", "one\n")]);
    planted.write("notes.txt", "one\nAPI_KEY=swordfish\n");
    let lines = planted.lines(None, &["notes.txt"], &["notes.txt"]);
    let told = lines[0]["content"].to_string();
    assert!(
        told.contains("API_KEY=••••") && told.contains("one"),
        "{told}"
    );
    assert!(!told.contains("swordfish"), "{told}");
}

#[test]
fn a_plain_move_of_a_secret_file_is_withheld_too() {
    let planted = Planted::new("changes-moved-secret", &[(".env", "TOKEN=1\nB=2\n")]);
    let to = planted.work.join("settings.txt");
    fs::rename(planted.work.join(".env"), to).unwrap();
    let row = planted.row("settings.txt");
    let told = of(&row, &["added", "bytes", "leftOut"]);
    assert_eq!(told, json!([null, null, "secret"]));
}

/// The file is not the merge's business, and a commit of it alone would end the merge.
#[test]
fn nothing_is_discarded_while_an_act_is_stopped() {
    let planted = Planted::unborn("changes-stopped");
    planted.write("b.txt", "1\n");
    planted.two_sides("a.txt");
    planted.write("b.txt", "2\n");
    assert_eq!(planted.row("b.txt")["canDiscard"], true);
    planted.tries(&["merge", "side"]);
    assert_eq!(planted.changes()["operation"], "merge");
    assert_eq!(planted.row("b.txt")["canDiscard"], false);
}

#[test]
fn a_deleted_document_is_named_by_what_the_last_commit_has() {
    let text = "---\nkind: capability\ntitle: Refund an order\n---\nText.\n";
    let planted = Planted::new("changes-deleted", &[("a.md", text), (".env.md", text)]);
    planted.remove("a.md");
    let row = planted.row("a.md");
    let named = json!({ "title": "Refund an order", "kind": "capability" });
    assert_eq!(row["document"], named);
    assert_eq!(
        of(&row, &["change", "bytes"]),
        json!(["deleted", text.len()])
    );
}

#[test]
fn more_files_than_are_drawn_are_counted_and_the_first_are_sent() {
    const FOLDERS: usize = 20;
    let planted = Planted::new("changes-many", &[("a.txt", "1\n")]);
    let in_each = MAX_ROWS / FOLDERS + 1;
    let more = FOLDERS * in_each;
    for at in 0..in_each {
        planted.write(&format!("many/00/{at:03}.txt"), "1\n");
    }
    let many = planted.work.join("many");
    for folder in 1..FOLDERS {
        test_git_settings::clone_folder(&many.join("00"), &many.join(format!("{folder:02}")));
    }
    planted.write("map/last.md", "1\n");
    let map = planted.work.join("map");
    let changes = changes_of(&map.to_string_lossy());
    assert_eq!(changes["total"], more + 1);
    let sent = paths(&changes);
    assert_eq!(sent.len(), MAX_ROWS);
    assert_eq!(sent[..2], ["map/last.md", "many/00/000.txt"]);
    assert_eq!(
        changed_file_count(&planted.vault(), &PageIndexes::default()),
        Some(more + 1)
    );
}

#[test]
fn a_lock_that_stands_is_named_and_the_rows_are_still_sent() {
    let planted = Planted::new("changes-lock", &[("a.txt", "1\n")]);
    planted.git(&["worktree", "add", "-q", "../linked", "-b", "linked"]);
    let linked = planted.work.join("../linked");
    fs::write(linked.join("a.txt"), "2\n").unwrap();
    let vault = linked.to_string_lossy().into_owned();
    assert_eq!(changes_of(&vault)["lock"], Value::Null);
    let lock = planted.work.join(".git/worktrees/linked/index.lock");
    fs::write(&lock, "").unwrap();
    let old = std::time::SystemTime::now() - std::time::Duration::from_secs(700);
    let file = fs::File::options().write(true).open(&lock).unwrap();
    file.set_modified(old).unwrap();
    let changes = changes_of(&vault);
    assert_eq!(paths(&changes), ["a.txt"]);
    let named = changes["lock"]["file"].as_str().unwrap();
    assert_eq!(
        confined_files::real_path(Path::new(named)).unwrap(),
        confined_files::real_path(&lock).unwrap()
    );
    assert!((700..760).contains(&changes["lock"]["forSeconds"].as_u64().unwrap()));
    assert_eq!(changed_file_count(&vault, &PageIndexes::default()), None);
    assert!(lock.exists(), "it is the other program's to take away");
}

#[test]
fn an_index_replaced_during_the_read_is_read_once_more() {
    let planted = Planted::new("changes-replaced", &[("a.txt", "1\n")]);
    let replace = |times: u32| {
        let reads = std::cell::Cell::new(0_u32);
        let ((), lock) = quietly(&planted.work, || {
            reads.set(reads.get() + 1);
            if reads.get() <= times {
                planted.write("b.txt", format!("{times} {}\n", reads.get()));
                planted.git(&["add", "b.txt"]);
            }
            Ok(())
        })
        .unwrap();
        (reads.get(), lock.is_some())
    };
    assert_eq!(replace(0), (1, false));
    assert_eq!(replace(1), (2, false), "the second read was quiet");
    assert_eq!(replace(2), (2, true), "somebody goes on writing");
}

/// Fewer rows would look like fewer changes, and none like nothing to commit.
#[test]
fn a_read_that_git_ends_with_an_error_is_an_error() {
    let planted = Planted::new("changes-failed", &[("a.txt", "1\n")]);
    planted.write("a.txt", "2\n");
    planted.write(".git/index", "no index");
    let failed = repository_changes(&planted.vault(), &PageIndexes::default()).unwrap_err();
    assert!(failed.starts_with("git-"), "{failed}");
    assert_eq!(
        changed_file_count(&planted.vault(), &PageIndexes::default()),
        None
    );
}

#[cfg(unix)]
#[test]
fn hooks_are_told_where_git_would_run_them() {
    let planted = Planted::new("changes-hooks", &[("a.txt", "1\n")]);
    let hooks = || {
        let changes = planted.changes();
        of(&changes["hooks"], &["commit", "prePush"])
    };
    let write = |path: &str, mode: u32| {
        use std::os::unix::fs::PermissionsExt;
        planted.write(path, "#!/bin/sh\n");
        let mode = fs::Permissions::from_mode(mode);
        fs::set_permissions(planted.work.join(path), mode).unwrap();
    };
    write(".git/hooks/pre-commit.sample", 0o755);
    write(".git/hooks/pre-push", 0o644);
    assert_eq!(
        hooks(),
        json!([false, false]),
        "a sample, and one not to be run"
    );
    write(".git/hooks/pre-push", 0o755);
    write(".git/hooks/commit-msg", 0o755);
    assert_eq!(hooks(), json!([true, true]));
    write("own hooks/pre-commit", 0o755);
    planted.git(&["config", "core.hooksPath", "own hooks"]);
    assert_eq!(hooks(), json!([true, false]));
    planted.git(&["config", "core.hooksPath", "nowhere"]);
    planted.git(&["config", "hook.check.event", "pre-push"]);
    planted.git(&["config", "hook.check.command", "true"]);
    assert_eq!(hooks(), json!([false, true]));
    planted.git(&["config", "hook.check.enabled", "false"]);
    assert_eq!(hooks(), json!([false, false]));
}

#[test]
fn only_a_plain_file_that_git_lists_is_given_to_an_editor() {
    let planted = Planted::new("changes-editor", &[("same.txt", "1\n")]);
    planted.write("run.sh", "#!/bin/sh\ntouch ran\n");
    planted.write(".git/info/exclude", "ignored\n");
    planted.write("ignored", "1\n");
    planted.nested("tools/other");
    let open = |path: &str| listed_file(&planted.vault(), path).unwrap();
    let root = confined_files::verbatim::canonicalize(&planted.work).unwrap();
    assert_eq!(open("run.sh"), Some(root.join("run.sh")));
    for refused in [
        "same.txt",
        "ignored",
        "../run.sh",
        "",
        ".git/config",
        "tools/other",
    ] {
        assert_eq!(open(refused), None, "{refused}");
    }
    let outside = test_folder::TestFolder::plain("changes-editor-outside");
    let refused = listed_file(&outside.to_string_lossy(), "run.sh");
    assert_eq!(refused, Err("git-repo-missing".into()));
}

#[cfg(unix)]
#[test]
fn a_link_is_told_by_its_target_and_neither_it_nor_what_is_behind_it_is_read() {
    use std::os::unix::fs::symlink;
    let planted = Planted::new("changes-links", &[("folder/a.md", "1\n")]);
    planted.write("token.md", "---\ntitle: never-sent\n---\n");
    symlink("token.md", planted.work.join("link.md")).unwrap();
    let row = planted.row("link.md");
    let told = of(&row, &["kind", "target", "bytes", "document"]);
    assert_eq!(told, json!(["link", "token.md", null, null]));
    fs::rename(planted.work.join("folder"), planted.work.join("moved")).unwrap();
    symlink("moved", planted.work.join("folder")).unwrap();
    for refused in ["link.md", "folder", "folder/a.md"] {
        assert_eq!(
            listed_file(&planted.vault(), refused),
            Ok(None),
            "{refused}"
        );
    }
    let lines = planted.lines(None, &["link.md", "folder"], &[]);
    assert_eq!(lines[0]["content"]["why"], "link");
    assert_eq!(lines[1]["content"]["why"], "link");
}
