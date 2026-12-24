use serde_json::{Value, json};

use super::*;

/// What the page's own parser answered before this one took its place.
pub(super) fn recorded() -> Value {
    serde_json::from_str(include_str!(
        "fixtures/connectors-as-the-page-read-them.json"
    ))
    .expect("the fixture reads")
}

pub(super) fn read(text: &[u8]) -> ConnectorsFile {
    match ConnectorsFile::read(text, || false).expect("reads") {
        Pass::ToTheEnd(file) => file,
        Pass::OutOfTime => panic!("it asks no time"),
    }
}

/// `told` as the page's parser spelled it: what is not there is left out.
fn as_the_page_had_it(told: &ConnectorsFile) -> Value {
    let ConnectorsFile::Ready { connectors, .. } = told else {
        return json!({ "connectors": [], "malformed": true, "secretLiteralKeys": [] });
    };
    let mut plain = Vec::new();
    let mut rows = serde_json::to_value(connectors).expect("writes");
    for row in rows.as_array_mut().expect("a list") {
        let name = row["name"].as_str().expect("a name").to_owned();
        for list in ["env", "headers"] {
            for entry in row[list].as_array_mut().expect("a list") {
                let entry = entry.as_object_mut().expect("an object");
                entry.retain(|_, value| !value.is_null());
                if entry.remove("hasPlainSecret") == Some(json!(true)) {
                    plain.push(format!(
                        "{name}.{}",
                        entry["name"].as_str().expect("a name")
                    ));
                    entry.insert("secretLiteral".into(), json!(true));
                }
            }
        }
        let row = row.as_object_mut().expect("an object");
        row.retain(|_, value| !value.is_null());
    }
    json!({ "connectors": rows, "malformed": false, "secretLiteralKeys": plain })
}

#[test]
fn every_shape_is_told_as_the_page_read_it() {
    let recorded = recorded();
    let reads = recorded["reads"].as_array().expect("a list");
    assert!(reads.len() > 60);
    let mut newer = Vec::new();
    for shape in reads {
        let case = shape["case"].as_str().expect("a name");
        let told = read(shape["text"].as_str().expect("a text").as_bytes());
        assert_eq!(as_the_page_had_it(&told), shape["told"], "{case}");
        if told == ConnectorsFile::Newer {
            newer.push(case);
        }
    }
    // The page called these damaged, as a file nobody can read.
    assert_eq!(
        newer,
        [
            "a newer version",
            "a much newer version of another shape",
            "the version twice, the last one newer",
        ]
    );
}

/// The three answers that are not the page's.
#[test]
fn what_is_told_otherwise_than_the_page_read_it() {
    let cut = br#"{"version":1,"connectors":[{"id":"c1","name":"cut \ud83d","transport":"http"}]}"#;
    let ConnectorsFile::Ready { connectors, .. } = read(cut) else {
        panic!("a cut emoji spoils no file")
    };
    assert_eq!(connectors[0].name, "cut \u{fffd}");

    assert_eq!(
        read(b"{\"version\":1,\"connectors\":[],\"note\":\"\xff\"}"),
        ConnectorsFile::Damaged
    );

    let large = format!(
        r#"{{"version":1,"connectors":[],"note":"{}"}}"#,
        "x".repeat(1024 * 1024)
    );
    assert_eq!(read(large.as_bytes()), ConnectorsFile::Damaged);
    let large_newer = large.replacen('1', "2", 1);
    assert_eq!(read(large_newer.as_bytes()), ConnectorsFile::Newer);
}

/// The page's forms ask the same rule of a name being typed (`connector-record.test.ts`).
#[test]
fn the_names_taken_for_a_credential_are_the_pages() {
    for name in recorded()["credentialNames"].as_array().expect("a list") {
        let (name, is_one) = (name[0].as_str().expect("a name"), &name[1]);
        assert_eq!(&json!(names_a_credential(name)), is_one, "{name:?}");
    }
}

#[test]
fn a_token_typed_by_hand_is_in_nothing_that_is_told() {
    const PLANTED: &str = "ntn_planted_by_hand";
    let row = format!(
        r#""id":"c1","name":"notion","transport":"stdio","token":"{PLANTED}",
        "env":[{{"name":"NOTION_TOKEN","value":"{PLANTED}","password":"{PLANTED}"}}],
        "headers":[{{"name":"Authorization","value":"Bearer {PLANTED}"}}]"#
    );
    for text in [
        format!(r#"{{"version":1,"connectors":[{{{row}}}]}}"#),
        format!(r#"{{"version":1,"connectors":[{{{row}"#),
        format!(r#"{{"version":2,"connectors":[{{{row}}}]}}"#),
        format!(r#"{{"version":"{PLANTED}","connectors":[]}}"#),
        format!(r#"{{"version":1,"connectors":"{PLANTED}"}}"#),
        PLANTED.to_owned(),
    ] {
        let told = read(text.as_bytes());
        let wire = serde_json::to_string(&told).expect("writes");
        assert!(!format!("{told:?}{wire}").contains(PLANTED), "{wire}");
        if let ConnectorsFile::Ready { connectors, .. } = &told {
            assert!(
                connectors[0].env[0].has_plain_secret && connectors[0].headers[0].has_plain_secret
            );
        }
    }
}
