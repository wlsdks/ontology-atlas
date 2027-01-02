use std::fs;

use changed_file::{Encoding, FileRead, Shows};

use crate::shop::{Shop, commit, git, numbered, write};

#[test]
fn an_edited_file_is_told_whole_with_both_numbers() {
    let shop = Shop::with(&[("a.ts", b"one\ntwo\nthree\n")]);
    write(shop.task(), "a.ts", b"one\n2\nand\nthree\n");
    assert_eq!(
        shop.rows("a.ts"),
        [
            "1 1  one Lf",
            "2 _ -two Lf",
            "_ 2 +2 Lf",
            "_ 3 +and Lf",
            "3 4  three Lf",
        ]
    );
    let file = shop.text("a.ts");
    assert!(file.changed_at.is_some());
}

/// Committed, staged, only on the disk, renamed, gone and new, in one task.
#[test]
fn the_counts_of_each_shape_are_those_of_the_list() {
    let long = numbered(1..=400);
    let shop = Shop::with(&[
        ("edited.ts", long.as_bytes()),
        ("moved.ts", long.as_bytes()),
        ("moved-as-it-was.ts", numbered(500..=600).as_bytes()),
        ("gone.ts", b"apart\nfrom the others\n"),
        ("untracked.ts", long.as_bytes()),
        ("empty.ts", b""),
        ("emptied.ts", b"one\n"),
        ("repeats.ts", "}\n\n{\n".repeat(80).as_bytes()),
    ]);
    let task = shop.task();
    let edited = long
        .replace("line 3\n", "")
        .replace("line 90\n", "line ninety\nand one\n")
        .replace("line 200\nline 201\n", "line 201\nline 200\n");
    write(task, "edited.ts", edited.as_bytes());
    commit(task, "edited");
    let edited = edited.replace("line 399\n", "last but one\n");
    write(task, "edited.ts", edited.as_bytes());
    git(task, &["add", "edited.ts"]);
    write(task, "edited.ts", format!("first\n{edited}").as_bytes());
    git(task, &["mv", "moved.ts", "in a folder.ts"]);
    let moved = long.replace("line 7\n", "line seven\n");
    write(task, "in a folder.ts", moved.as_bytes());
    git(task, &["mv", "moved-as-it-was.ts", "as-it-was.ts"]);
    fs::remove_file(task.join("gone.ts")).unwrap();
    git(task, &["rm", "-q", "--cached", "untracked.ts"]);
    let untracked = long.replace("line 10\n", "");
    write(task, "untracked.ts", untracked.as_bytes());
    write(task, "empty.ts", b"now\n");
    write(task, "emptied.ts", b"");
    write(task, "new.ts", b"one\ntwo");
    write(task, "staged.ts", b"one\n");
    git(task, &["add", "staged.ts"]);
    let repeats = "}\n\n{\n".repeat(83).replacen("{\n", "{ //\n", 2);
    write(task, "repeats.ts", repeats.as_bytes());

    let listed = shop.listed();
    assert_eq!(listed.files.len(), 10, "{:?}", listed.files);
    for file in &listed.files {
        if file.path == "as-it-was.ts" {
            assert!(matches!(shop.text(&file.path).shows, Shows::OnlyName));
        } else {
            shop.rows(&file.path);
        }
    }
    // A setting of the person's changes both or none.
    for (setting, value) in [
        ("diff.algorithm", "histogram"),
        ("diff.context", "0"),
        ("diff.interHunkContext", "40"),
        ("diff.suppressBlankEmpty", "true"),
        ("diff.noprefix", "true"),
        ("color.ui", "always"),
    ] {
        git(&shop.main(), &["config", setting, value]);
        for name in ["edited.ts", "repeats.ts", "in a folder.ts"] {
            shop.rows(name);
        }
    }
}

#[test]
fn a_renamed_a_gone_and_a_new_file_say_how() {
    let long = numbered(1..=20);
    let shop = Shop::with(&[("a.ts", long.as_bytes()), ("gone.ts", b"one\n")]);
    let task = shop.task();
    git(task, &["mv", "a.ts", "b.ts"]);
    assert!(matches!(shop.text("b.ts").shows, Shows::OnlyName));
    write(task, "b.ts", format!("{long}more\n").as_bytes());
    assert_eq!(shop.rows("b.ts").len(), 21);
    fs::remove_file(task.join("gone.ts")).unwrap();
    write(task, "new.ts", b"one\n");
    let how = |path: &str| serde_json::to_value(shop.text(path).how).unwrap();
    let renamed = serde_json::json!({ "kind": "renamed", "before": "a.ts" });
    assert_eq!(how("b.ts"), renamed);
    assert_eq!(how("gone.ts"), serde_json::json!({ "kind": "deleted" }));
    assert_eq!(how("new.ts"), serde_json::json!({ "kind": "new" }));
    assert_eq!(shop.rows("gone.ts"), ["1 _ -one Lf"]);
    assert_eq!(shop.rows("new.ts"), ["_ 1 +one Lf"]);
    assert!(shop.text("gone.ts").changed_at.is_none());
    // The name it had is no changed file any more.
    assert!(matches!(shop.read("a.ts"), FileRead::NoLongerChanged));
}

#[test]
fn each_line_says_how_it_ends() {
    let shop = Shop::with(&[("a.ts", b"one\ntwo")]);
    write(shop.task(), "a.ts", b"one\r\ntwo\n");
    assert_eq!(
        shop.rows("a.ts"),
        [
            "1 _ -one Lf",
            "2 _ -two NoNewline",
            "_ 1 +one Crlf",
            "_ 2 +two Lf",
        ]
    );
}

/// Git compares what it would keep, so a carriage return it adds by itself is no change.
#[test]
fn a_carriage_return_git_wrote_is_no_change() {
    let shop = Shop::with(&[
        ("a.txt", b"one\ntwo\n"),
        (".gitattributes", b"*.txt text\n"),
    ]);
    write(shop.task(), "a.txt", b"one\r\n2\r\n");
    assert_eq!(
        shop.rows("a.txt"),
        ["1 1  one Crlf", "2 _ -two Lf", "_ 2 +2 Crlf"]
    );
}

#[test]
fn bytes_that_are_no_text_are_said() {
    let shop = Shop::with(&[("latin.txt", b"caf\xe9\n"), ("picture", b"\0\x01")]);
    write(shop.task(), "latin.txt", b"caf\xe9s\n");
    write(shop.task(), "picture", b"\0\x02");
    write(shop.task(), "new picture", b"\0\x02");
    assert_eq!(
        shop.rows("latin.txt"),
        ["1 _ -caf\u{fffd} Lf", "_ 1 +caf\u{fffd}s Lf"]
    );
    let Shows::Rows { encoding, .. } = shop.text("latin.txt").shows else {
        panic!("rows");
    };
    assert_eq!(encoding, Encoding::NotUtf8);
    for name in ["picture", "new picture"] {
        assert!(matches!(shop.text(name).shows, Shows::Binary), "{name}");
    }
    fs::remove_file(shop.task().join("picture")).unwrap();
    assert!(matches!(shop.text("picture").shows, Shows::Binary));
}

#[test]
fn a_name_is_no_option_no_pattern_and_no_command() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let mut names = vec![
        "--output=x",
        "-p",
        "a [1] {2}.ts",
        "\u{cde8}\u{c18c}.ts",
        "$(id).ts",
    ];
    if cfg!(unix) {
        names.extend(["*.ts", "new\nline.ts", "tab\t\"quote\".ts"]);
    }
    let files: Vec<(&str, &[u8])> = names.iter().map(|name| (*name, &b"one\n"[..])).collect();
    let shop = Shop::with(&files);
    for name in &names {
        write(shop.task(), name, b"two\n");
        assert_eq!(shop.rows(name), ["1 _ -one Lf", "_ 1 +two Lf"], "{name}");
    }
    assert!(!shop.task().join("x").exists());
}

#[cfg(unix)]
#[test]
fn a_file_that_only_may_run_now_and_an_empty_one_say_so() {
    use std::os::unix::fs::PermissionsExt;
    let shop = Shop::with(&[("run.sh", b"one\n"), ("tool.png", b"\0"), ("gone", b"")]);
    let task = shop.task();
    for name in ["run.sh", "tool.png"] {
        fs::set_permissions(task.join(name), fs::Permissions::from_mode(0o755)).unwrap();
        assert!(matches!(shop.text(name).shows, Shows::OnlyMode), "{name}");
    }
    write(task, "tool.png", b"\0\0");
    assert!(matches!(shop.text("tool.png").shows, Shows::Image));
    write(task, "new", b"");
    fs::remove_file(task.join("gone")).unwrap();
    for name in ["new", "gone"] {
        assert!(matches!(shop.text(name).shows, Shows::Empty), "{name}");
    }
}

#[test]
fn a_file_is_in_the_newest_commit_only_as_it_stands_there() {
    let shop = Shop::with(&[("src/장바구니.ts", b"one\ntwo\n"), ("a[1].ts", b"one\n")]);
    let task = shop.task();
    let is_committed = |name| shop.is_committed(name);
    assert_eq!(is_committed("src/장바구니.ts"), Some(true));
    assert_eq!(is_committed("a[1].ts"), Some(true), "no pattern");
    write(task, "src/장바구니.ts", b"one\r\ntwo\r\n");
    assert_eq!(is_committed("src/장바구니.ts"), Some(true), "line ends");
    write(task, "src/장바구니.ts", b"one\nmine\n");
    write(task, "new.ts", b"one\n");
    assert_eq!(is_committed("src/장바구니.ts"), Some(false));
    assert_eq!(is_committed("new.ts"), Some(false));
    commit(task, "mine");
    assert_eq!(is_committed("src/장바구니.ts"), Some(true));
    git(task, &["checkout", "-q", "--orphan", "empty"]);
    assert_eq!(is_committed("new.ts"), None, "no commit yet");
}
