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
    // The line above and the one below are among them.
    assert_eq!((&answer["shown"], &answer["total"]), (&json!(5), &json!(5)));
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
        // The text both started from stands on lines 4 and 5.
        let place = json!([{
            "line": 2, "before": ["one"],
            "ours": [plain("ours")],
            "theirsLine": 7, "theirs": [plain("theirs")],
            "afterLine": 9, "after": ["three"],
        }]);
        assert_eq!(answer["places"], place, "{style}");
        assert!(!answer.to_string().contains("two"));
    }
}

/// `before` and `after` of each place, by the numbers their lines hold.
fn around(planted: &Planted, text: &str) -> Vec<(Value, Value)> {
    planted.write("a.txt", text);
    let answer = lines(planted, "a.txt");
    let on_disk: Vec<&str> = text.lines().collect();
    let places = answer["places"].as_array().unwrap().iter();
    let each = places.map(|place| {
        let line_at = |name: &str| {
            let at = usize::try_from(place[name].as_u64().unwrap()).unwrap();
            on_disk.get(at - 1).copied()
        };
        assert_eq!(line_at("line"), Some("<<<<<<< HEAD"));
        assert_eq!(line_at("theirsLine"), Some("theirs"));
        assert_eq!(
            line_at("afterLine"),
            place["after"][0].as_str().or_else(|| line_at("afterLine"))
        );
        (place["before"].clone(), place["after"].clone())
    });
    each.collect()
}

const PLACE: &str = "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> side\n";

#[test]
fn a_line_between_two_places_stands_once() {
    let planted = usual("lines-between");
    let ends = |from: usize, to: usize| json!((from..to).collect::<Vec<_>>());
    for apart in [0, 1, 3, 4, 6, 7] {
        let between: String = (0..apart).map(|at| format!("{at}\n")).collect();
        let found = around(&planted, &format!("{PLACE}{between}{PLACE}"));
        // The place below takes its lines first.
        let of_next = apart.min(3);
        let numbers = |lines: &Value| -> Value {
            let lines = lines.as_array().unwrap().iter();
            lines
                .map(|line| line.as_str().unwrap().parse::<usize>().unwrap())
                .collect()
        };
        let [first, second] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!((&first.0, &second.1), (&json!([]), &json!([])));
        assert_eq!(
            numbers(&first.1),
            ends(0, (apart - of_next).min(3)),
            "{apart}"
        );
        assert_eq!(numbers(&second.0), ends(apart - of_next, apart), "{apart}");
    }
}

#[test]
fn the_lines_around_a_place_end_with_the_file() {
    let planted = usual("lines-ends");
    let long = "1\n2\n3\n4\n";
    let expected = |before: &[&str], after: &[&str]| vec![(json!(before), json!(after))];
    let three = ["2", "3", "4"];
    let cases = [
        (PLACE.to_string(), expected(&[], &[])),
        (PLACE.trim_end().to_string(), expected(&[], &[])),
        (
            format!("{long}{PLACE}{long}"),
            expected(&three, &["1", "2", "3"]),
        ),
        (format!("1\n{PLACE}last"), expected(&["1"], &["last"])),
    ];
    for (text, expected) in cases {
        assert_eq!(around(&planted, &text), expected, "{text}");
        let text = text.replace('\n', "\r\n");
        assert_eq!(around(&planted, &text), expected, "{text:?}");
    }
}

#[test]
fn a_side_with_no_line_has_the_number_of_the_next_mark() {
    let planted = usual("lines-empty-side");
    planted.write("a.txt", "<<<<<<< HEAD\nours\n=======\n>>>>>>> side\nx\n");
    let place = &lines(&planted, "a.txt")["places"][0];
    assert_eq!(
        (&place["theirsLine"], &place["afterLine"]),
        (&json!(4), &json!(5))
    );
    assert_eq!(
        (&place["theirs"], &place["after"]),
        (&json!([]), &json!(["x"]))
    );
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
fn a_secret_written_out_on_a_side_is_hidden() {
    let planted = usual("lines-secret");
    let text = "one\n<<<<<<< HEAD\nAPI_KEY=swordfish\n=======\nAPI_KEY=hunter2\n>>>>>>> side\n";
    planted.write("a.txt", text);
    let answer = lines(&planted, "a.txt");
    assert_eq!(answer["form"], "sides");
    let told = answer.to_string();
    let differs = json!([{"text": "API_KEY=", "marked": false}, {"text": "••••", "marked": true}]);
    for side in ["ours", "theirs"] {
        assert_eq!(answer["places"][0][side][0]["pieces"], differs, "{side}");
    }
    assert!(
        !told.contains("swordfish") && !told.contains("hunter2"),
        "{told}"
    );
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
