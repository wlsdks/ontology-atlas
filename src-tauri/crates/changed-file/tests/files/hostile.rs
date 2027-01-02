use std::fs;
use std::thread::sleep;
use std::time::Duration;

use changed_file::{Changed, SecretRules, Withheld};
use serde_json::json;

use crate::shop::{PLANTED, RULES, Shop, commit, git, sent_without_secret, why_withheld, write};

#[test]
fn a_secret_name_before_or_after_a_rename_is_withheld_before_the_origin_is_asked() {
    let secret = format!("{PLANTED}\ntwo\nthree\nfour\n");
    let shop = Shop::with(&[(".env", secret.as_bytes()), ("b.ts", b"one\n")]);
    let task = shop.task();
    git(task, &["mv", ".env", "notes.ts"]);
    write(task, "folder/.env.local", secret.as_bytes());
    let of_origin = |_: &Changed<'_>| -> Option<Withheld> { panic!("nothing was read") };
    let rules = SecretRules {
        of_origin: &of_origin,
        ..RULES
    };
    for name in ["notes.ts", "folder/.env.local"] {
        let why = why_withheld(&shop.read_by(name, rules));
        assert_eq!(why, "secret-name", "{name}");
    }
}

/// A copy of an `.env` that Git never saw has no origin to tell of.
#[test]
fn a_secret_written_out_under_a_plain_name_is_hidden_in_its_line_alone() {
    let shop = Shop::with(&[("notes.txt", b"one\nDB_PASSWORD=old-hunter2\n")]);
    let text = format!("one\nDB_PASSWORD={PLANTED}\nPORT=80\n");
    write(shop.task(), "notes.txt", text.as_bytes());
    sent_without_secret(&shop.read("notes.txt"));
    let shown = [
        "1 1  one Lf",
        "2 _ -DB_PASSWORD=•••• Lf",
        "_ 2 +DB_PASSWORD=•••• Lf",
        "_ 3 +PORT=80 Lf",
    ];
    assert_eq!(shop.rows("notes.txt"), shown);
}

#[test]
fn what_the_caller_says_of_the_origin_is_the_answer() {
    let shop = Shop::with(&[("a.ts", b"one\n")]);
    write(shop.task(), "a.ts", format!("{PLANTED}\n").as_bytes());
    for (why, said) in [
        (Withheld::FromSecret, "from-secret"),
        (Withheld::UnknownOrigin, "unknown-origin"),
    ] {
        let of_origin = |changed: &Changed<'_>| {
            assert_eq!(changed.names, ["a.ts", "a.ts"].get(..1).unwrap());
            Some(why)
        };
        let rules = SecretRules {
            of_origin: &of_origin,
            ..RULES
        };
        assert_eq!(why_withheld(&shop.read_by("a.ts", rules)), said);
    }
}

#[cfg(unix)]
#[test]
fn a_name_nobody_can_judge_is_withheld() {
    tempfile::allow_names_windows_cannot_have();
    let shop = Shop::with(&[]);
    for name in ["a:b.ts", "a\\b.ts"] {
        write(shop.task(), name, PLANTED.as_bytes());
        assert_eq!(why_withheld(&shop.read(name)), "unclear-name", "{name}");
    }
}

/// Its bytes are no text, and the file beside it has the name they are read as.
#[cfg(unix)]
#[test]
fn a_name_that_two_files_can_have_shows_the_text_of_neither() {
    let twin = "n\u{FFFD}.ts";
    let shop = Shop::with(&[(twin, PLANTED.as_bytes())]);
    let (main, task) = (shop.main(), shop.task());
    let id = git(&main, &["rev-parse", &format!("HEAD:{twin}")]);
    let entry = shop.root.join("entry");
    let line = [b"100644 ", id.as_bytes(), b"\tn\xff.ts\0"].concat();
    fs::write(&entry, line).unwrap();
    let mut index = std::process::Command::new("git");
    index.args(["update-index", "-z", "--index-info"]);
    index.stdin(fs::File::open(&entry).unwrap());
    let ended = index.current_dir(&main).status().unwrap();
    assert!(ended.success());
    git(&main, &["commit", "-qm", "both"]);
    // Not every disk can hold the name, so the task has the commit without a checkout.
    git(task, &["update-ref", "refs/heads/task", "main"]);
    git(task, &["read-tree", "HEAD"]);
    let answer = shop.read(twin);
    assert_eq!(why_withheld(&answer), "unclear-name");
    let deleted = json!({ "kind": "deleted" });
    assert_eq!(
        crate::shop::sent_without_secret(&answer)["file"]["how"],
        deleted
    );
}

#[test]
fn a_file_git_keeps_in_another_form_is_withheld() {
    let attributes = b"*.id ident\n*.wide working-tree-encoding=UTF-16LE\n";
    let shop = Shop::with(&[(".gitattributes", attributes), ("a.id", b"$Id$\n")]);
    write(
        shop.task(),
        "a.id",
        format!("$Id: {PLANTED} $\nx\n").as_bytes(),
    );
    write(shop.task(), "a.wide", b"a\0\n\0");
    for name in ["a.id", "a.wide"] {
        assert_eq!(why_withheld(&shop.read(name)), json!("converted"), "{name}");
    }
}

/// Every program a setting or an attribute can name leaves a mark, whoever wrote the setting.
#[cfg(unix)]
#[test]
fn no_program_starts_and_a_filtered_file_is_named_alone() {
    let mut shop = Shop::with(&[
        (
            ".gitattributes",
            b"*.own filter=own\n*.repo filter=repo\n*.ts diff=shown\n",
        ),
        ("a.ts", b"one\n"),
    ]);
    let (main, root) = (shop.main(), shop.root.clone());
    let started = root.join("started");
    let mark = root.join("mark.sh");
    fs::write(
        &mark,
        format!(
            "#!/bin/sh\necho \"$0 $*\" >> '{}'\ncat\n",
            started.display()
        ),
    )
    .unwrap();
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&mark, fs::Permissions::from_mode(0o755)).unwrap();
    }
    let program = mark.to_str().unwrap();
    let hooks = root.join("hooks");
    fs::create_dir(&hooks).unwrap();
    fs::copy(&mark, hooks.join("post-index-change")).unwrap();
    let settings = [
        ("filter.repo.clean", program),
        ("filter.repo.process", program),
        ("filter.repo.required", "true"),
        ("diff.shown.command", program),
        ("diff.shown.textconv", program),
        ("diff.external", program),
        ("core.fsmonitor", program),
        ("core.pager", program),
        ("pager.diff", "true"),
        ("core.hooksPath", hooks.to_str().unwrap()),
    ];
    for (name, value) in settings {
        git(&main, &["config", name, value]);
    }
    let mine = root.join("mine.gitconfig");
    fs::write(
        &mine,
        format!("[filter \"own\"]\n clean = {program}\n smudge = {program}\n"),
    )
    .unwrap();
    let task = shop.task().to_path_buf();
    write(&task, "a.ts", b"two\n");
    write(&task, "new.own", PLANTED.as_bytes());
    write(&task, "new.repo", PLANTED.as_bytes());
    let _ = fs::remove_file(&started);

    shop.with_variable("GIT_CONFIG_GLOBAL", &mine);
    shop.with_variable("GIT_EXTERNAL_DIFF", program);
    shop.with_variable("GIT_PAGER", program);
    assert_eq!(shop.rows("a.ts").len(), 2);
    for name in ["new.own", "new.repo"] {
        assert_eq!(why_withheld(&shop.read(name)), "filter", "{name}");
    }
    assert_eq!(fs::read_to_string(&started).unwrap_or_default(), "");

    // The plain Git starts them: what was planted works.
    git(&task, &["diff", "HEAD", "--", "a.ts"]);
    assert_ne!(fs::read_to_string(&started).unwrap_or_default(), "");
}

#[test]
fn a_read_leaves_the_index_and_the_repository_as_they_were() {
    let shop = Shop::with(&[("a.ts", b"one\n"), ("touched.ts", b"one\n")]);
    let task = shop.task();
    write(task, "b.ts", b"one\n");
    commit(task, "b");
    write(task, "a.ts", b"two\n");
    git(task, &["add", "a.ts"]);
    let files = || {
        let mut found = Vec::new();
        let mut folders = vec![shop.root.clone()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                let facts = fs::symlink_metadata(&path).unwrap();
                if facts.is_dir() {
                    folders.push(path);
                } else {
                    let changed_at = facts.modified().unwrap();
                    found.push((fs::read(&path).unwrap(), changed_at, path));
                }
            }
        }
        found.sort_by(|(_, _, one), (_, _, other)| one.cmp(other));
        found
    };
    // Git would write the index anew for a file that was only touched, once its time has settled.
    sleep(Duration::from_millis(1100));
    write(task, "touched.ts", b"one\n");
    write(task, "a.ts", b"three\n");
    let before = files();
    assert_eq!(shop.rows("a.ts").len(), 2);
    assert_eq!(shop.rows("b.ts").len(), 1);
    assert!(files() == before, "a file was written");
}
