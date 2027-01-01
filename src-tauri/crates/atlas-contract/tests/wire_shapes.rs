//! What `#[wire(…)]` writes, as JSON and as TypeScript. What it refuses is in `src/wrong_shapes.rs`.

use std::collections::BTreeMap;

use atlas_contract::{ByteSize, Count, List, Millis, Moment, Text, wire};
use serde_json::json;
use ts_rs::{Config, TS};

#[wire(output)]
struct RoundId(String);

/// One request that left.
#[wire(output)]
struct SentRow {
    round_id: RoundId,
    sent_at: Moment,
    waited_ms: Millis,
    read_bytes: Option<ByteSize>,
    what: SentWhat,
    ended: Ended,
    by_model: BTreeMap<String, Count>,
}

#[wire(output)]
enum SentWhat {
    OnePassage { passage_chars: Count },
    Nothing,
}

#[wire(output)]
enum Ended {
    InTime,
}

#[wire(input)]
#[derive(Debug, PartialEq)]
struct SentLogInput {
    wants_all: Option<bool>,
}

#[wire(input)]
#[derive(Debug, PartialEq)]
enum AskedRows {
    EveryRow {},
    OneRow { row_number: u32 },
    SomeRows { wants_all: Option<bool> },
}

/// A code of ours, which no text of a person can become.
#[wire(output)]
struct Refusal {
    code: &'static str,
    detail: Option<&'static str>,
}

#[wire(output)]
#[derive(Debug, Default, PartialEq)]
enum Pace {
    #[default]
    Calm,
    Quick,
}

fn moment(text: &str) -> Moment {
    Moment::parse(text).expect("a moment")
}

#[test]
fn an_answer_has_one_spelling() {
    let row = |what| SentRow {
        round_id: RoundId("r1".into()),
        sent_at: moment("2026-12-24T07:13:54+09:00"),
        waited_ms: Millis::of(12),
        read_bytes: None,
        what,
        ended: Ended::InTime,
        by_model: BTreeMap::from([("small".into(), Count::of(2))]),
    };
    let told = serde_json::to_value(row(SentWhat::OnePassage {
        passage_chars: Count::of(5),
    }))
    .expect("writes");
    let spelled = json!({
        "roundId": "r1",
        "sentAt": "2026-12-23T22:13:54.000Z",
        "waitedMs": 12,
        "readBytes": null,
        "what": { "kind": "one-passage", "passageChars": 5 },
        "ended": "in-time",
        "byModel": { "small": 2 },
    });
    assert_eq!(
        told["ended"], spelled["ended"],
        "[R-SER-2] a word is kebab-case"
    );
    assert_eq!(told, spelled);
    let nothing = serde_json::to_value(row(SentWhat::Nothing)).expect("writes");
    assert_eq!(nothing["what"], json!({ "kind": "nothing" }));
}

#[test]
fn an_input_may_leave_out_what_is_optional_and_nothing_else() {
    let none = SentLogInput { wants_all: None };
    for left_out in [json!({}), json!({ "wantsAll": null })] {
        assert_eq!(
            serde_json::from_value::<SentLogInput>(left_out).unwrap(),
            none
        );
    }
    let one = json!({ "kind": "one-row", "rowNumber": 3 });
    assert_eq!(
        serde_json::from_value::<AskedRows>(one).unwrap(),
        AskedRows::OneRow { row_number: 3 }
    );
    for left_out in [
        json!({ "kind": "some-rows" }),
        json!({ "kind": "some-rows", "wantsAll": null }),
    ] {
        assert_eq!(
            serde_json::from_value::<AskedRows>(left_out).unwrap(),
            AskedRows::SomeRows { wants_all: None }
        );
    }
    let every = json!({ "kind": "every-row" });
    assert_eq!(
        serde_json::from_value::<AskedRows>(every).unwrap(),
        AskedRows::EveryRow {}
    );
    assert!(serde_json::from_value::<SentLogInput>(json!({ "wantsAll": true, "x": 1 })).is_err());
    for open in [
        json!({ "kind": "every-row", "x": 1 }),
        json!({ "kind": "one-row", "rowNumber": 3, "x": 1 }),
    ] {
        assert!(
            serde_json::from_value::<AskedRows>(open.clone()).is_err(),
            "{open}"
        );
    }
}

#[test]
fn the_page_reads_the_spelling_the_json_has() {
    let config = Config::new().with_large_int("number");
    let declared = |text: String| text.split_whitespace().collect::<Vec<_>>().join(" ");
    for (type_, wanted) in [
        (RoundId::decl(&config), "type RoundId = string;"),
        (Ended::decl(&config), "type Ended = \"in-time\";"),
        (Count::decl(&config), "type Count = number;"),
        (Moment::decl(&config), "type Moment = string;"),
        (
            SentWhat::decl(&config),
            "type SentWhat = { \"kind\": \"one-passage\", passageChars: Count, } | { \"kind\": \"nothing\" };",
        ),
        (
            SentRow::decl(&config),
            "type SentRow = { roundId: RoundId, sentAt: Moment, waitedMs: Millis, readBytes: ByteSize | null, what: SentWhat, ended: Ended, byModel: { [key in string]: Count }, };",
        ),
        (
            SentLogInput::decl(&config),
            "type SentLogInput = { wantsAll?: boolean | null, };",
        ),
        (
            AskedRows::decl(&config),
            "type AskedRows = { \"kind\": \"every-row\", } | { \"kind\": \"one-row\", rowNumber: number, } | { \"kind\": \"some-rows\", wantsAll?: boolean | null, };",
        ),
        (
            Refusal::decl(&config),
            "type Refusal = { code: string, detail: string | null, };",
        ),
        (Pace::decl(&config), "type Pace = \"calm\" | \"quick\";"),
    ] {
        assert_eq!(declared(type_), wanted);
    }
}

#[test]
fn a_code_of_ours_and_a_default_cross() {
    let refusal = Refusal {
        code: "starting",
        detail: None,
    };
    assert_eq!(
        json!(refusal),
        json!({ "code": "starting", "detail": null })
    );
    assert_eq!(
        json!([Pace::default(), Pace::Quick]),
        json!(["calm", "quick"])
    );
}

#[test]
fn a_quantity_is_a_number_the_page_reads_exactly() {
    let largest = json!(9_007_199_254_740_991_u64);
    assert_eq!(json!(Count::of(u64::MAX)), largest);
    assert_eq!(json!(ByteSize::of(1 << 53)), largest);
    assert_eq!(json!(Millis::of(7)), json!(7));
}

#[test]
fn a_moment_is_a_date_a_time_and_an_offset() {
    assert_eq!(
        json!(moment("2026-12-24T07:13:54.5678Z")),
        json!("2026-12-24T07:13:54.567Z")
    );
    let told = json!("2026-12-24T07:13:54.567Z");
    let read = serde_json::from_value::<Moment>(told);
    assert_eq!(read.unwrap(), moment("2026-12-24T07:13:54.567Z"));
    assert!(moment("2026-12-24T01:00:00+09:00") < moment("2026-12-24T00:00:00Z"));
    for no_moment in [
        "",
        "yesterday",
        "2026-12-24",
        "2026-12-24T07:13:54",
        "2026-02-30T00:00:00Z",
        "0000-01-01T00:00:00+01:00",
        "9999-12-31T23:59:59-01:00",
        "2026-12-24T07:13:54+99:99",
    ] {
        assert_eq!(Moment::parse(no_moment), None, "{no_moment}");
        let refused = serde_json::from_value::<Moment>(json!(no_moment));
        assert!(refused.is_err(), "{no_moment}");
    }
}

#[test]
fn a_moment_moves_by_a_duration_as_far_as_one_can_be_written() {
    let last = moment("9999-12-31T23:59:59.999Z");
    let five_minutes = Millis::of(300_000);
    assert_eq!(
        moment("2026-12-24T23:58:00Z").after(five_minutes),
        Some(moment("2026-12-25T00:03:00Z"))
    );
    assert_eq!(last.after(Millis::of(0)), Some(last));
    assert_eq!(
        moment("9999-12-31T23:59:59.998Z").after(Millis::of(1)),
        Some(last)
    );
    for too_far in [Millis::of(1), Millis::of(u64::MAX)] {
        assert_eq!(last.after(too_far), None);
    }
}

#[wire(input)]
#[derive(Debug, PartialEq)]
struct ShelfNoteInput {
    note: Text<4>,
    by_whom: Option<Text<4>>,
}

#[test]
fn a_text_is_refused_over_its_limit_and_is_a_string_to_the_page() {
    let read = |note: &str| serde_json::from_value::<ShelfNoteInput>(json!({ "note": note }));
    assert_eq!(
        read("넷이다!").expect("four characters").note.as_str(),
        "넷이다!"
    );
    let refused = read("다섯이다!").expect_err("five characters");
    assert!(
        refused.to_string().contains("over 4 characters"),
        "{refused}"
    );
    let page = ShelfNoteInput::inline(&Config::new());
    assert_eq!(page, "{ note: string, byWhom?: string | null, }");
}

#[wire(input)]
#[derive(Debug, PartialEq)]
struct ShelfNotesInput {
    notes: List<ShelfNoteInput, 2>,
}

#[test]
fn a_list_is_refused_over_its_limit_and_is_an_array_to_the_page() {
    let read = |count: usize| {
        let notes = vec![json!({ "note": "one", "byWhom": null }); count];
        serde_json::from_value::<ShelfNotesInput>(json!({ "notes": notes }))
    };
    assert_eq!(read(2).expect("two items").notes.into_vec().len(), 2);
    let refused = read(3).expect_err("three items");
    assert!(refused.to_string().contains("over 2 items"), "{refused}");
    let page = ShelfNotesInput::inline(&Config::new());
    assert_eq!(page, "{ notes: Array<ShelfNoteInput>, }");
}
