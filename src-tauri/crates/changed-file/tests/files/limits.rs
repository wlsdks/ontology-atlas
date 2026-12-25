use std::time::Duration;

use changed_file::{FileRead, LONGEST_LINE, MOST_BYTES, MOST_ROWS, Row, Shows};
use serde_json::json;
use task_changes::NotRead;

use crate::shop::{Shop, git, write};

#[test]
fn a_side_over_the_limit_is_told_by_its_size_alone() {
    let most = usize::try_from(MOST_BYTES).unwrap();
    let line = [&vec![b'a'; most / 8 - 1][..], b"\n"].concat();
    let full = line.repeat(8);
    let over = [&full[..], b"b"].concat();
    let shop = Shop::with(&[
        ("was.ts", &over),
        ("is.ts", b"one\n"),
        ("full.ts", b"one\n"),
    ]);
    write(shop.task(), "was.ts", b"one\n");
    write(shop.task(), "is.ts", &over);
    write(shop.task(), "new.ts", &over);
    write(shop.task(), "full.ts", &full);
    for name in ["was.ts", "is.ts", "new.ts"] {
        let shows = serde_json::to_value(shop.text(name).shows).unwrap();
        let told = json!({ "kind": "too-large", "limitBytes": MOST_BYTES });
        assert_eq!(shows, told, "{name}");
    }
    assert_eq!(shop.rows("full.ts").len(), 9);
}

#[test]
fn a_file_over_the_limit_shows_its_changes_and_how_much_lies_between() {
    let lines = |count: usize| crate::shop::numbered(1..=count);
    let shop = Shop::with(&[("a.ts", lines(MOST_ROWS).as_bytes())]);
    let edited = |text: String| text.replace("line 10\n", "ten\n").replace("line 90\n", "");
    let one_more = |text: String| text + "last\n";
    write(
        shop.task(),
        "a.ts",
        lines(MOST_ROWS).replace("line 9\n", "").as_bytes(),
    );
    assert_eq!(shop.rows("a.ts").len(), MOST_ROWS);

    write(
        shop.task(),
        "a.ts",
        one_more(edited(lines(MOST_ROWS))).as_bytes(),
    );
    let rows = shop.rows("a.ts");
    let told = [
        "6 left out",
        "7 7  line 7 Lf",
        "8 8  line 8 Lf",
        "9 9  line 9 Lf",
        "10 _ -line 10 Lf",
        "_ 10 +ten Lf",
        "11 11  line 11 Lf",
        "12 12  line 12 Lf",
        "13 13  line 13 Lf",
        "73 left out",
        "87 87  line 87 Lf",
        "88 88  line 88 Lf",
        "89 89  line 89 Lf",
        "90 _ -line 90 Lf",
        "91 90  line 91 Lf",
        "92 91  line 92 Lf",
        "93 92  line 93 Lf",
        "2904 left out",
        "2998 2997  line 2998 Lf",
        "2999 2998  line 2999 Lf",
        "3000 2999  line 3000 Lf",
        "_ 3000 +last Lf",
    ];
    assert_eq!(rows, told);
}

#[test]
fn a_change_of_too_many_lines_is_told_by_its_count() {
    let shop = Shop::with(&[("a.ts", "a\n".repeat(9000).as_bytes())]);
    let with_more = |more: usize| "a\n".repeat(9000 - more) + &"b\n".repeat(MOST_ROWS - more);
    write(shop.task(), "a.ts", with_more(1).as_bytes());
    assert_eq!(shop.rows("a.ts").len(), 1 + 3 + MOST_ROWS);
    write(shop.task(), "a.ts", (with_more(1) + "b\n").as_bytes());
    let shows = serde_json::to_value(shop.text("a.ts").shows).unwrap();
    let told = json!({ "kind": "too-many-lines", "changed": MOST_ROWS + 1, "limit": MOST_ROWS });
    assert_eq!(shows, told);
}

#[test]
fn a_long_line_is_cut_and_says_how_much_is_left_out() {
    let shop = Shop::with(&[]);
    let (fits, long) = (
        "\u{cde8}".repeat(LONGEST_LINE),
        "\u{cde8}".repeat(LONGEST_LINE + 7),
    );
    write(shop.task(), "a.ts", format!("{fits}\n{long}\n").as_bytes());
    let Shows::Rows { rows, .. } = shop.text("a.ts").shows else {
        panic!("rows");
    };
    let told = rows.iter().map(|row| match row {
        Row::Line { line } => (
            line.text.0 == fits,
            line.cut.map(atlas_contract::Count::get),
        ),
        Row::Gap { .. } => panic!("it is short"),
    });
    assert_eq!(told.collect::<Vec<_>>(), [(true, None), (true, Some(7))]);
}

#[test]
fn a_read_out_of_time_says_so() {
    let mut shop = Shop::with(&[]);
    write(shop.task(), "a.ts", b"one\n");
    shop.time = Duration::ZERO;
    let late = shop.read("a.ts");
    assert!(
        matches!(late, FileRead::NotRead { why: NotRead::Late }),
        "{late:?}"
    );
}

#[test]
fn only_a_changed_file_of_the_task_is_read() {
    let shop = Shop::with(&[("back.ts", b"one\n"), (".gitignore", b"ignored.ts\n")]);
    let task = shop.task();
    let outside = shop.root.join("outside.ts");
    write(&shop.root, "outside.ts", b"private\n");
    write(task, "ignored.ts", b"private\n");
    write(task, "folder/a.ts", b"one\n");
    let inner = task.join("inner");
    test_git_settings::repository(&inner, &test_git_settings::TESTER);
    write(&inner, "theirs.ts", b"one\n");
    write(task, "back.ts", b"two\n");
    assert_eq!(shop.rows("back.ts").len(), 2);
    write(task, "back.ts", b"one\n");
    for path in [
        "",
        "kept.ts",
        "back.ts",
        "ignored.ts",
        "folder",
        "folder/",
        "folder//a.ts",
        "./folder/a.ts",
        "folder/../folder/a.ts",
        "../outside.ts",
        "../shop/kept.ts",
        "inner/theirs.ts",
        "*",
        "nowhere.ts",
        ".git",
        outside.to_str().unwrap(),
        task.join("folder/a.ts").to_str().unwrap(),
    ] {
        let answer = shop.read(path);
        assert!(
            matches!(answer, FileRead::NoLongerChanged),
            "{path}: {answer:?}"
        );
    }
}

#[test]
fn a_task_in_the_middle_of_a_merge_is_not_read() {
    let shop = Shop::with(&[("a.ts", b"one\n")]);
    write(shop.task(), "a.ts", b"mine\n");
    crate::shop::commit(shop.task(), "mine");
    write(&shop.main(), "a.ts", b"main\n");
    crate::shop::commit(&shop.main(), "main");
    let merge = std::process::Command::new("git")
        .args(["merge", "main"])
        .current_dir(shop.task())
        .output();
    assert!(!merge.unwrap().status.success());
    let merging = shop.read("a.ts");
    let why = NotRead::Merging;
    assert!(
        matches!(merging, FileRead::NotRead { why: read } if read == why),
        "{merging:?}"
    );
    git(shop.task(), &["merge", "--abort"]);
    assert_eq!(shop.rows("a.ts").len(), 2);
}
