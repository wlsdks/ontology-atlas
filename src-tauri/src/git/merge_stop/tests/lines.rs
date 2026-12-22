//! The two sides of a conflict, each apart.

use super::*;

fn lines(planted: &Planted, path: &str) -> Value {
    json!(git_conflict_lines(planted.vault(), path.to_string()).unwrap())
}

fn plain(text: &str) -> Value {
    json!({"pieces": [{"text": text, "marked": false}], "alike": false})
}

#[test]
fn each_side_has_its_lines_and_the_words_only_it_has() {
    let text = |line: &str| format!("Title\n{line}\nend\n");
    let (before, ours, theirs) = (
        text("The order waits for the payment."),
        text("The order waits for the card payment.\nOnly here."),
        text("The order waits for the bank payment."),
    );
    let sides = Sides {
        before: &[("a.md", &before)],
        ours: &[Write("a.md", ours.as_bytes())],
        theirs: &[Write("a.md", theirs.as_bytes())],
    };
    let planted = sides.stop("lines-words");
    let answer = lines(&planted, "a.md");
    assert_eq!(answer["form"], "sides");
    assert_eq!(answer["stamp"], file(&planted, "a.md")["stamp"]);
    assert_eq!((&answer["shown"], &answer["total"]), (&json!(3), &json!(3)));
    let place = &answer["places"][0];
    assert_eq!(place["line"], 2);
    let line = |word: &str| {
        json!({"pieces": [
            {"text": "The order waits for the ", "marked": false},
            {"text": word, "marked": true},
            {"text": " payment.", "marked": false},
        ], "alike": true})
    };
    assert_eq!(place["ours"], json!([line("card"), plain("Only here.")]));
    assert_eq!(place["theirs"], json!([line("bank")]));
}

#[test]
fn the_text_both_started_from_is_under_neither_side() {
    let sides = Sides {
        before: &[("a.txt", COMMON)],
        ours: &[Write("a.txt", OURS)],
        theirs: &[Write("a.txt", THEIRS)],
    };
    for style in ["diff3", "zdiff3"] {
        let planted = sides.commit("lines-diff3");
        planted.git(&["config", "merge.conflictStyle", style]);
        planted.tries(&["merge", "side"]);
        assert!(text(&planted, "a.txt").unwrap().contains("|||||||"));
        let answer = lines(&planted, "a.txt");
        let place = json!([{"line": 2, "ours": [plain("ours")], "theirs": [plain("theirs")]}]);
        assert_eq!(answer["places"], place, "{style}");
        assert!(!answer.to_string().contains("two"));
    }
}

#[test]
fn marks_that_do_not_pair_leave_the_file_as_it_stands() {
    let planted = usual("lines-half");
    planted.write("a.txt", "one\n<<<<<<< HEAD\nours\ntheirs\n>>>>>>> side\n");
    let answer = lines(&planted, "a.txt");
    assert_eq!(answer["form"], "asItStands");
    let expected = ["one", "<<<<<<< HEAD", "ours", "theirs", ">>>>>>> side"];
    assert_eq!(answer["lines"], json!(expected));
    assert_eq!((&answer["shown"], &answer["total"]), (&json!(5), &json!(5)));
    planted.write("a.txt", "one\nboth\n");
    assert_eq!(lines(&planted, "a.txt")["lines"], json!(["one", "both"]));
}

#[test]
fn a_file_one_side_deleted_has_the_lines_of_the_other() {
    let sides = Sides {
        before: &[("gone.txt", COMMON), ("lost.txt", COMMON)],
        ours: &[Write("gone.txt", OURS), Remove("lost.txt")],
        theirs: &[Remove("gone.txt"), Write("lost.txt", THEIRS)],
    };
    let planted = sides.stop("lines-one-side");
    for (path, line) in [("gone.txt", "ours"), ("lost.txt", "theirs")] {
        let answer = lines(&planted, path);
        assert_eq!(answer["form"], "oneSide");
        assert_eq!(answer["lines"], json!(["one", line, "three"]));
        assert_eq!((&answer["shown"], &answer["total"]), (&json!(3), &json!(3)));
    }
}

#[test]
fn a_long_conflict_says_how_much_of_it_is_shown() {
    let long = |word: &str| -> String { (0..2_000).map(|at| format!("{word} {at}\n")).collect() };
    let (ours, theirs) = (long("ours"), long("theirs"));
    let sides = Sides {
        before: &[("a.txt", "one\n")],
        ours: &[Write("a.txt", ours.as_bytes())],
        theirs: &[Write("a.txt", theirs.as_bytes())],
    };
    let planted = sides.stop("lines-long");
    let started = std::time::Instant::now();
    let answer = lines(&planted, "a.txt");
    assert!(started.elapsed().as_secs() < 20, "{:?}", started.elapsed());
    assert_eq!(
        (&answer["shown"], &answer["total"]),
        (&json!(3_000), &json!(4_000))
    );
    let count = |side: &str| answer["places"][0][side].as_array().unwrap().len();
    assert_eq!((count("ours"), count("theirs")), (2_000, 1_000));
}

#[test]
fn what_is_no_text_says_why() {
    let large = "x".repeat(3 * 1024 * 1024);
    let sides = Sides {
        before: &[
            ("a.png", "\0one"),
            (".env", "one\n"),
            ("large.txt", "one\n"),
        ],
        ours: &[
            Write("a.png", b"\0ours"),
            Write(".env", b"TOKEN=ours\n"),
            Write("large.txt", large.as_bytes()),
        ],
        theirs: &[
            Write("a.png", b"\0theirs"),
            Write(".env", b"TOKEN=theirs\n"),
            Write("large.txt", b"two\n"),
        ],
    };
    let planted = sides.stop("lines-none");
    for (path, why) in [
        ("a.png", "binary"),
        (".env", "secret"),
        ("large.txt", "tooLarge"),
    ] {
        let answer = lines(&planted, path);
        assert_eq!(
            (&answer["form"], &answer["why"]),
            (&json!("none"), &json!(why))
        );
        assert!(!answer.to_string().contains("TOKEN"));
    }
    planted.remove("a.png");
    assert_eq!(lines(&planted, "a.png")["why"], "unreadable");
    assert_eq!(lines(&planted, "readme.txt"), Value::Null);
}
