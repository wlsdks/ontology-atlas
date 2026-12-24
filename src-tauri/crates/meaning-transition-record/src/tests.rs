//! The record rules against what the TypeScript module wrote and refused
//! (`goldens/typescript-records.json`, written by that module before it was removed), and the
//! JSON reader under them.

use std::collections::HashMap;

use crate::json::{self, Json, Object, stable, stringify};
use crate::rules::{
    PrepareAnswer, RecordError, VerifyAnswer, assert_link, decision_artifact, parse, parse_text,
    prepare, serialize, text_digest, verifies, verify_text,
};

const GOLDENS: &str = include_str!("goldens/typescript-records.json");

fn goldens() -> Object {
    match json::parse(GOLDENS) {
        Ok(Json::Object(goldens)) => goldens,
        other => panic!("the goldens are one JSON object: {other:?}"),
    }
}

fn list<'a>(goldens: &'a Object, key: &str) -> &'a [Json] {
    goldens.get(key).and_then(Json::as_array).expect("a list")
}

fn text<'a>(case: &'a Json, key: &str) -> &'a str {
    case.get(key).and_then(Json::as_str).expect("a string")
}

fn snapshot(input: &Json) -> Object {
    match prepare(input) {
        Ok(PrepareAnswer::Snapshot {
            record: Json::Object(record),
            ..
        }) => record,
        other => panic!("a snapshot: {other:?}"),
    }
}

fn without_decision_artifact(input: &Json) -> Json {
    let mut input = input.as_object().expect("an object").clone();
    let mut proposal = input
        .get("proposal")
        .and_then(Json::as_object)
        .expect("a proposal")
        .clone();
    let artifacts = proposal
        .get("artifacts")
        .and_then(Json::as_object)
        .expect("artifacts");
    proposal.set("artifacts", Json::Object(artifacts.without("decision")));
    input.set("proposal", Json::Object(proposal));
    Json::Object(input)
}

#[test]
fn every_record_the_typescript_wrote_is_written_again_byte_for_byte() {
    let goldens = goldens();
    let mut records: HashMap<&str, Object> = HashMap::new();
    let mut written = 0;
    for case in list(&goldens, "cases") {
        let name = text(case, "name");
        let input = case.get("input").expect("an input");
        if let Some(error) = case.get("error").and_then(Json::as_str) {
            let refused = prepare(input).expect_err(name);
            assert_eq!(refused.detail(), error, "{name}");
            assert_eq!(refused.code(), "meaning-transition-invalid", "{name}");
            continue;
        }
        let record = snapshot(input);
        let markdown = text(case, "markdown");
        assert_eq!(serialize(&record).as_deref(), Ok(markdown), "{name}");
        assert_eq!(
            record.get("recordDigest").and_then(Json::as_str),
            Some(text(case, "recordDigest")),
            "{name}"
        );
        assert_eq!(
            record.get("outcome").and_then(Json::as_str),
            Some(text(case, "outcome")),
            "{name}"
        );
        let sealed = snapshot(&without_decision_artifact(input));
        assert_eq!(
            serialize(&sealed).as_deref(),
            Ok(markdown),
            "{name} sealed here"
        );
        if let Some(previous) = case.get("previous").and_then(Json::as_str) {
            assert_eq!(assert_link(&records[previous], &record), Ok(()), "{name}");
        }
        records.insert(name, record);
        written += 1;
    }
    assert_eq!(written, 27);
}

#[test]
fn every_record_the_typescript_wrote_reads_back_as_it_read_it() {
    let goldens = goldens();
    for case in list(&goldens, "cases") {
        let Some(markdown) = case.get("markdown").and_then(Json::as_str) else {
            continue;
        };
        let name = text(case, "name");
        if matches!(case.get("parses"), Some(Json::Bool(true))) {
            let record = parse(markdown).expect(name);
            assert!(verifies(&record), "{name}");
            assert_eq!(serialize(&record).as_deref(), Ok(markdown), "{name}");
            let digest = text_digest(&decision_artifact(&record));
            let named = record
                .get("proposal")
                .and_then(|proposal| proposal.get("artifacts"))
                .and_then(|artifacts| artifacts.get("decision"))
                .and_then(|decision| decision.get("contentDigest"))
                .and_then(Json::as_str);
            assert_eq!(named, Some(digest.as_str()), "{name}");
        } else {
            // A raw U+2028 ends the TypeScript reader's line; it still refuses that record.
            assert_eq!(
                parse(markdown).map(|_| ()),
                Err(RecordError::Unreadable(
                    "Meaning transition v2 metadata is invalid.".into()
                )),
                "{name}"
            );
        }
    }
    for case in list(&goldens, "tampered") {
        let name = text(case, "name");
        let read = parse(text(case, "markdown"));
        match case.get("error").and_then(Json::as_str) {
            None => assert!(read.is_ok(), "{name}: {read:?}"),
            Some(error) => assert_eq!(
                read.map(|_| ())
                    .map_err(|refused| refused.detail().to_string()),
                Err(error.to_string()),
                "{name}"
            ),
        }
    }
}

fn case(name: &str) -> Json {
    list(&goldens(), "cases")
        .iter()
        .find(|case| text(case, "name") == name)
        .expect("the case")
        .clone()
}

fn basic() -> (Json, String) {
    let case = case("basic");
    let markdown = text(&case, "markdown").to_string();
    (case.get("input").expect("an input").clone(), markdown)
}

fn terminal(name: &str) -> Object {
    parse(text(&case(name), "markdown")).expect("parses")
}

/// The record with the value at `path` replaced and every other byte kept.
fn changed(record: &Object, path: &[&str], value: Json) -> Object {
    let (key, below) = path.split_first().expect("a path");
    let value = if below.is_empty() {
        value
    } else {
        let inner = record.get(key).and_then(Json::as_object);
        Json::Object(changed(inner.expect("an object"), below, value))
    };
    let mut record = record.clone();
    record.set(*key, value);
    record
}

/// The record under a digest that holds for what it now says, as a forger would seal it.
fn resealed(mut record: Object) -> Object {
    let content = Json::Object(record.without("recordDigest"));
    let digest = text_digest(&stringify(&stable(&content)));
    record.set("recordDigest", Json::String(digest));
    record
}

#[test]
fn a_record_without_a_meaning_decision_is_not_created() {
    let input = json::parse(r#"{"meaningDecision":null}"#).expect("json");
    assert!(matches!(
        prepare(&input),
        Ok(PrepareAnswer::NotCreated {
            reason: "meaning_decision_unavailable"
        })
    ));
}

#[test]
fn verify_gives_the_markdown_of_a_record_whose_digests_hold() {
    let (_, markdown) = basic();
    let record = parse(&markdown).expect("parses");
    let text = stringify(&Json::Object(record.clone()));
    match verify_text(&text) {
        Ok(VerifyAnswer::Verified {
            markdown: written,
            decision_artifact: artifact,
        }) => {
            assert_eq!(written, markdown);
            assert_eq!(artifact, decision_artifact(&record));
        }
        other => panic!("verified: {other:?}"),
    }
    let mut changed = record;
    let mut task = changed
        .get("task")
        .and_then(Json::as_object)
        .expect("task")
        .clone();
    task.set("label", Json::text("Changed"));
    changed.set("task", Json::Object(task));
    assert!(matches!(
        verify_text(&stringify(&Json::Object(changed))),
        Ok(VerifyAnswer::Unverified)
    ));
    assert!(matches!(verify_text("[1]"), Ok(VerifyAnswer::Unverified)));
    assert!(matches!(verify_text("{"), Ok(VerifyAnswer::Unverified)));
}

#[test]
fn a_forged_record_fails_even_under_a_recomputed_record_digest() {
    let failed = terminal("terminal-partial-failed");
    assert!(verifies(&resealed(failed.clone())));
    let another_digest = Json::text(&format!("sha256:{}", "a".repeat(64)));
    for (part, value) in [
        (&["proposal", "rowManifestDigest"][..], another_digest),
        (&["outcome"], Json::text("accepted_complete")),
    ] {
        let forged = resealed(changed(&failed, part, value));
        assert!(!verifies(&forged), "{part:?} was forged unseen");
    }
}

#[test]
fn parse_with_the_next_record_checks_the_link() {
    let after = |decision: &str, next: &Object| {
        let next = stringify(&Json::Object(next.clone()));
        parse_text(text(&case(decision), "markdown"), Some(&next)).map(|_| ())
    };
    let next = terminal("terminal-complete");
    assert_eq!(after("basic", &next), Ok(()));
    let another_id = "819f2753-2f91-4e2a-8638-b69051965d3b";
    let another_digest = format!("sha256:{}", "f".repeat(64));
    for (part, value) in [
        (&["previous", "eventId"][..], another_id),
        (&["previous", "createdAt"], "2026-09-14T08:00:02.000Z"),
        (&["previous", "recordDigest"], another_digest.as_str()),
        (&["task", "label"], "Changed"),
        (&["proposal", "operation"], "create_concept"),
        (&["meaningDecision", "rationale"], "Changed"),
        (&["reviewEvidence", "source", "revision"], "another"),
        (&["acpCorrelation", "sessionId"], "another session"),
    ] {
        assert_eq!(
            after("basic", &changed(&next, part, Json::text(value))),
            Err(RecordError::ChainBroken),
            "{part:?}"
        );
    }

    // With no review to repeat the identity, only the link compares it.
    let next = terminal("review-unavailable-terminal");
    assert_eq!(after("review-unavailable", &next), Ok(()));
    assert_eq!(
        after(
            "review-unavailable",
            &changed(&next, &["identity", "userEventId"], Json::text("another"))
        ),
        Err(RecordError::ChainBroken)
    );
}

#[test]
fn errors_read_as_a_code_and_the_sentence_typescript_threw() {
    assert_eq!(
        RecordError::ChainBroken.to_string(),
        "meaning-transition-chain-broken: Meaning transition v2 chain changed or lost its sealed basis."
    );
    assert_eq!(
        RecordError::Invalid("Task identity is invalid.").to_string(),
        "meaning-transition-invalid: Task identity is invalid."
    );
}

#[test]
fn a_record_over_the_byte_budget_is_refused() {
    let (input, _) = basic();
    let mut input = input.as_object().expect("object").clone();
    input.set(
        "remainingQuestions",
        Json::Array(vec![Json::String("x".repeat(1_000_000))]),
    );
    let record = snapshot(&without_decision_artifact(&Json::Object(input)));
    assert_eq!(serialize(&record), Err(RecordError::TooLarge));
    assert_eq!(
        parse(&"x".repeat(1_000_001)).map(|_| ()),
        Err(RecordError::TooLarge)
    );
}

#[test]
fn json_keeps_the_order_javascript_lists_keys_in() {
    let value = json::parse(r#"{"b":1,"10":2,"a":3,"2":4,"b":5,"02":6}"#).expect("json");
    assert_eq!(stringify(&value), r#"{"2":4,"10":2,"b":5,"a":3,"02":6}"#);
    assert_eq!(
        stringify(&stable(&value)),
        r#"{"2":4,"10":2,"02":6,"a":3,"b":5}"#
    );
}

/// The order Node 24 gives for these keys; bytewise order would put `A` and `aZ` first.
#[test]
fn json_sorts_keys_as_locale_compare_in_english_does() {
    let value =
        json::parse(r#"{"aZ":1,"ab":2,"a_b":3,"A":4,"a":5,"가":6,"é":7,"e":8}"#).expect("json");
    assert_eq!(
        stringify(&stable(&value)),
        r#"{"a":5,"A":4,"a_b":3,"ab":2,"aZ":1,"e":8,"é":7,"가":6}"#
    );
}

#[test]
fn json_numbers_read_and_write_as_javascript_does() {
    for (text, written) in [
        ("0.30000000000000004", "0.30000000000000004"),
        ("1e21", "1e+21"),
        ("1E-7", "1e-7"),
        ("-0", "0"),
        ("1.0", "1"),
        ("9007199254740993", "9007199254740992"),
        ("1e400", "null"),
        ("5e-324", "5e-324"),
        ("123.456e5", "12345600"),
    ] {
        assert_eq!(
            stringify(&json::parse(text).expect(text)),
            written,
            "{text}"
        );
    }
    for refused in ["01", "1.", ".5", "+1", "1e", "-", "NaN", "0x10"] {
        assert!(json::parse(refused).is_err(), "{refused}");
    }
}

#[test]
fn json_strings_read_every_escape_and_refuse_a_lone_surrogate() {
    let value = json::parse(r#""a\"\\\/\b\f\n\r\t\u0001\u00e9\ud83d\ude00""#).expect("json");
    assert_eq!(value, Json::text("a\"\\/\u{8}\u{c}\n\r\t\u{1}é😀"));
    assert_eq!(stringify(&value), r#""a\"\\/\b\f\n\r\t\u0001é😀""#);
    for refused in [
        r#""\ud83d""#,
        r#""\ude00""#,
        "\"a\nb\"",
        r#""\x""#,
        r#""abc"#,
    ] {
        assert!(json::parse(refused).is_err(), "{refused}");
    }
}

#[test]
fn json_refuses_trailing_text_and_nesting_past_the_bound() {
    assert!(json::parse(" {} ").is_ok());
    assert!(json::parse("{} x").is_err());
    assert!(json::parse("[1,]").is_err());
    assert!(json::parse(r#"{"a":1,}"#).is_err());
    assert!(json::parse(&format!("{}{}", "[".repeat(200), "]".repeat(200))).is_ok());
    assert!(json::parse(&format!("{}{}", "[".repeat(300), "]".repeat(300))).is_err());
}
