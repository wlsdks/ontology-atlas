#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::os::unix::fs::symlink;
use std::time::Duration;

use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};

use super::{MOST_BYTES, TaskAskFile, TaskAskFileInput};
use crate::compositions::task_asks::tests::{Desk, offer, press};

/// What the page is told of the file that this request of the agent is about.
fn told(desk: &Desk, ask: &str) -> Value {
    let input: TaskAskFileInput = serde_json::from_value(json!({ "ask": ask })).unwrap();
    let budget = Budget::of(Duration::from_secs(5));
    let told = Fetches::<TaskAskFile>::fetch(&desk.reads, input, &budget).unwrap();
    serde_json::to_value(told).unwrap()
}

fn writes(file: &str) -> (&'static str, Value) {
    (
        "Write",
        json!({ "file_path": file, "content": "one\nnew\n" }),
    )
}

fn ask_of(desk: &Desk, file: &str) -> String {
    let asks = serde_json::to_value(desk.asks()).unwrap();
    let mut asks = asks.as_array().unwrap().iter();
    let ask = asks.find(|ask| {
        ask["what"]["file"]
            .as_str()
            .is_some_and(|name| name.ends_with(file))
    });
    ask.unwrap()["id"].as_str().unwrap().to_owned()
}

fn not_shown(why: &str) -> Value {
    json!({ "kind": "not-shown", "why": why })
}

#[test]
fn tells_which_lines_go_from_a_file_that_would_be_written_anew_and_that_nothing_is_there_yet() {
    let desk = Desk::asking(&[
        writes("cart.ts"),
        writes("src/new.ts"),
        writes("장바구니.md"),
    ]);
    fs::write(desk.folder().join("cart.ts"), "one\ntwo\n").unwrap();
    fs::write(desk.folder().join("장바구니.md"), "").unwrap();
    // The lines there are, and how many of them go and come.
    let there = |ask: &str| {
        let told = told(&desk, ask);
        assert_eq!(told["kind"], "there");
        assert_eq!(told["isCommitted"], false, "nobody committed it");
        let shows = &told["shows"];
        [&told["lines"], &shows["removed"], &shows["added"]].map(|count| count.as_u64().unwrap())
    };
    let cart = ask_of(&desk, "cart.ts");
    assert_eq!(there(&cart), [2, 1, 1]);
    assert_eq!(there(&ask_of(&desk, "장바구니.md")), [0, 0, 2]);
    assert_eq!(
        told(&desk, &ask_of(&desk, "new.ts")),
        json!({ "kind": "new" })
    );
    // As it is now, not as it was when the agent asked.
    fs::write(desk.folder().join("cart.ts"), "three\n").unwrap();
    assert_eq!(there(&cart), [1, 1, 2]);
}

#[test]
fn tells_why_a_text_is_not_shown_and_no_word_of_it() {
    let outside = Desk::asking(&[]);
    let away = outside.folder().join("away.ts");
    fs::write(&away, "s3cret").unwrap();
    let desk = Desk::asking(&[
        writes(".env"),
        writes("photo.bin"),
        writes("old.txt"),
        writes("long.txt"),
        writes(away.to_str().unwrap()),
        writes("led.ts"),
        writes("folder"),
    ]);
    let at = |name: &str| desk.folder().join(name);
    let led = ask_of(&desk, "led.ts");
    fs::write(at(".env"), "s3cret").unwrap();
    fs::write(at("photo.bin"), b"s3cret\0").unwrap();
    fs::write(at("old.txt"), b"s3cret \xb0\xa1").unwrap();
    fs::write(
        at("long.txt"),
        "a".repeat(usize::try_from(MOST_BYTES).unwrap() + 1),
    )
    .unwrap();
    fs::create_dir(at("folder")).unwrap();
    // A link that was put there after the agent asked.
    symlink(&away, at("led.ts")).unwrap();
    for (file, why) in [
        (".env", "secret"),
        ("photo.bin", "binary"),
        ("old.txt", "binary"),
        ("long.txt", "too-large"),
        ("away.ts", "outside"),
        ("folder", "unreadable"),
    ] {
        assert_eq!(told(&desk, &ask_of(&desk, file)), not_shown(why), "{file}");
    }
    assert_eq!(told(&desk, &led), not_shown("link"));
}

/// A secret that is not there is not told of either.
#[test]
fn says_the_same_of_a_secret_name_whether_the_file_is_there() {
    let desk = Desk::asking(&[writes(".env")]);
    assert_eq!(told(&desk, &ask_of(&desk, ".env")), not_shown("secret"));
}

#[test]
fn reads_nothing_for_a_request_that_writes_no_whole_file_or_waits_no_more() {
    let desk = Desk::asking(&[("Bash", json!({ "command": "one" })), writes("cart.ts")]);
    fs::write(desk.folder().join("cart.ts"), "s3cret").unwrap();
    let not_asked = json!({ "kind": "not-asked" });
    let cart = ask_of(&desk, "cart.ts");
    let refuse = json!({ "kind": "refuse", "reason": "no" });
    let acts = desk.acts();
    assert_eq!(press(&acts, &offer(&acts, &cart, &refuse).unwrap()), "done");
    let command = serde_json::to_value(desk.asks()).unwrap()[0]["id"].clone();
    for ask in [command.as_str().unwrap(), &cart, "no id"] {
        assert_eq!(told(&desk, ask), not_asked, "{ask}");
    }
}
