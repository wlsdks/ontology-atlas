use serde_json::{Value, json};

use super::FinishedCheckRead;
use crate::VaultRecord;
use crate::log::Pass;

fn read(text: &str) -> Value {
    match FinishedCheckRead::read(text.as_bytes(), || false).expect("reads") {
        Pass::ToTheEnd(read) => serde_json::to_value(read).expect("writes"),
        Pass::OutOfTime => panic!("the time was never up"),
    }
}

fn check() -> Value {
    json!({
        "v": 1, "id": "run-1", "endedAt": "2026-12-17T03:00:02.000Z", "branch": "main",
        "otherBranch": null, "concepts": 3, "compared": 2, "notDated": 1,
        "leftOut": ["capabilities/ship"], "partlyListed": false, "hasCode": true,
        "totalFindings": 1, "tooMany": false, "newKnown": true,
        "findings": [finding()],
    })
}

fn finding() -> Value {
    json!({
        "conceptId": "__proto__", "rule": "namesGoneFile", "path": "src/old.ts",
        "date": null, "daysBehind": null, "isNew": true,
    })
}

fn with(change: &Value) -> String {
    let mut check = check();
    for (name, value) in change.as_object().expect("fields") {
        check[name] = value.clone();
    }
    check.to_string()
}

#[test]
fn a_first_check_is_told_as_the_first() {
    let first =
        with(&json!({ "isFirst": true, "newKnown": false, "findings": [], "totalFindings": 0 }));
    assert_eq!(read(&first)["check"]["isFirst"], true);
}

#[test]
fn a_finished_check_is_told_with_its_findings() {
    let mut told = check();
    told.as_object_mut().expect("fields").remove("v");
    told["isFirst"] = json!(false);
    told["findings"] = json!([{
        "conceptId": "__proto__", "rule": "names-gone-file", "path": "src/old.ts",
        "changedAt": null, "daysBehind": null, "isNew": true,
    }]);
    assert_eq!(
        read(&check().to_string()),
        json!({ "kind": "finished", "check": told })
    );
    // A file from before the list was written names none of those it left out.
    let mut unnamed = check();
    unnamed.as_object_mut().expect("fields").remove("leftOut");
    assert_eq!(read(&unnamed.to_string())["check"]["leftOut"], json!([]));
}

#[test]
fn no_file_text_is_no_check_and_a_newer_one_is_newer_whatever_it_holds() {
    for cut_at_the_start in ["", " \n"] {
        assert_eq!(read(cut_at_the_start), json!({ "kind": "absent" }));
    }
    for newer in [
        with(&json!({ "v": 2 })),
        with(&json!({ "v": 2.0 })),
        json!({ "v": 3, "findings": { "another": "shape" } }).to_string(),
        json!({ "v": 2, "padding": "a".repeat(4_000_001) }).to_string(),
        json!({ "padding": "a".repeat(4_000_001), "v": 2 }).to_string(),
    ] {
        assert_eq!(read(&newer), json!({ "kind": "newer" }));
    }
}

#[test]
fn a_file_with_anything_unexpected_is_damaged_whole() {
    let mut cut = check().to_string();
    cut.truncate(90);
    let changed = |field: &str, value: Value| {
        let mut one = finding();
        one[field] = value;
        with(&json!({ "findings": [one] }))
    };
    for (what, text) in [
        ("cut short", cut),
        ("another shape", "[1, 2]".into()),
        ("nothing at all", "null".into()),
        ("an older format", with(&json!({ "v": 0 }))),
        ("a rule no check has", changed("rule", json!("runThis"))),
        ("no concept", changed("conceptId", json!(""))),
        (
            "a path that is not text",
            changed("path", json!({ "toString": 1 })),
        ),
        (
            "a mark that is not a yes or no",
            changed("isNew", json!("true")),
        ),
        ("a change on no day", changed("date", json!("last night"))),
        (
            "a date nobody can read",
            with(&json!({ "endedAt": "last night" })),
        ),
        (
            "fewer found than listed",
            with(&json!({ "totalFindings": 0 })),
        ),
        (
            "a cut list that does not say so",
            with(&json!({ "totalFindings": 9 })),
        ),
        (
            "a new mark beside too many",
            with(&json!({ "totalFindings": 9, "tooMany": true })),
        ),
        (
            "a new mark where new is not known",
            with(&json!({ "newKnown": false })),
        ),
        ("a negative count", with(&json!({ "notDated": -1 }))),
        ("a branch that is not text", with(&json!({ "branch": 7 }))),
        (
            "a left-out concept that is not text",
            with(&json!({ "leftOut": [7] })),
        ),
        (
            "left-out concepts that are no list",
            with(&json!({ "leftOut": "a" })),
        ),
        (
            "more left out than it counted",
            with(&json!({ "leftOut": ["a", "b"] })),
        ),
        (
            "more left out than a check names",
            with(&json!({ "notDated": 5_001, "leftOut": vec!["a"; 5_001] })),
        ),
        (
            "more findings than a check keeps",
            with(&json!({ "totalFindings": 5_001, "findings": vec![finding(); 5_001] })),
        ),
        (
            "longer than any check writes",
            " ".repeat(4_000_001) + &check().to_string(),
        ),
        ("nesting past the parser", "[".repeat(200_000)),
    ] {
        assert_eq!(read(&text), json!({ "kind": "damaged" }), "{what}");
    }
}
