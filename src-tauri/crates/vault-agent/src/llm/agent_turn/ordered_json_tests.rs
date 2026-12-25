//! The ordered JSON tree: what `JSON.parse` accepts, what `JSON.stringify` prints.

use super::ordered_json::{Json, js_normalized, parse, to_pretty_text, to_serde, to_text};

#[test]
fn numbers_print_as_javascript_prints_them() {
    let cases = [
        (12.0, "12"),
        (0.300_000_000_000_000_04, "0.30000000000000004"),
        (1e-7, "1e-7"),
        (0.000_001, "0.000001"),
        (12_345_678_901_234_567_890.0, "12345678901234567000"),
        (1e21, "1e+21"),
        (123e20, "1.23e+22"),
        (-0.0, "0"),
        (-1.5, "-1.5"),
        (5e-324, "5e-324"),
        (1_765_756_800_000.0, "1765756800000"),
        // Halfway between two shortest texts, JavaScript takes the even digit.
        (2.0_f64.powi(-25), "2.9802322387695312e-8"),
        (2.0_f64.powi(49) + 0.25, "562949953421312.2"),
    ];
    for (number, printed) in cases {
        let received = Json::Number(format!("{number:e}"));
        assert_eq!(
            js_normalized(&received),
            Json::Number(printed.into()),
            "{number:e}"
        );
    }
}

#[test]
fn a_parse_keeps_key_order_and_number_text() {
    let text = r#"{"b":1,"2":"two","1":"one","n":12.0,"b":2}"#;
    let raw = parse(text).unwrap();
    assert_eq!(to_text(&raw), text);
    assert_eq!(
        to_text(&js_normalized(&raw)),
        r#"{"1":"one","2":"two","b":2,"n":12}"#
    );
}

#[test]
fn a_parse_refuses_what_json_parse_refuses() {
    for text in [
        "",
        "{",
        "[1,]",
        "01",
        "1.",
        "\"a\nb\"",
        "{\"a\" 1}",
        "nul",
        "1 2",
        "\"\\x\"",
    ] {
        assert!(parse(text).is_none(), "{text:?}");
    }
    assert_eq!(
        parse(" \t\n[1e5, -0, \"\\ud83d\\ude80\\u00e9\"] ").unwrap(),
        Json::Array(vec![
            Json::Number("1e5".into()),
            Json::Number("-0".into()),
            Json::str("🚀é"),
        ])
    );
    assert_eq!(parse("\"\\ud83d\"").unwrap(), Json::str("\u{fffd}"));
}

#[test]
fn strings_escape_as_json_stringify_escapes_them() {
    let value = Json::str("\"\\\u{8}\u{c}\n\r\t\u{1}\u{7f}\u{2028}é");
    assert_eq!(
        to_text(&value),
        "\"\\\"\\\\\\b\\f\\n\\r\\t\\u0001\u{7f}\u{2028}é\""
    );
}

#[test]
fn pretty_text_is_json_stringify_with_two_spaces() {
    let value = parse(r#"{"a":[1,{"b":[]}],"c":{}}"#).unwrap();
    assert_eq!(
        to_pretty_text(&value),
        "{\n  \"a\": [\n    1,\n    {\n      \"b\": []\n    }\n  ],\n  \"c\": {}\n}"
    );
}

#[test]
fn the_bridge_reads_normalized_numbers_as_it_read_the_webview_s() {
    let normalized =
        js_normalized(&parse(r#"{"limit":12.0,"big":12345678901234567890,"tiny":1e-7}"#).unwrap());
    let value = to_serde(&normalized);
    assert_eq!(value["limit"].as_u64(), Some(12));
    assert_eq!(value["big"].as_u64(), Some(12_345_678_901_234_567_000));
    assert_eq!(value["tiny"].as_f64(), Some(1e-7));
}
