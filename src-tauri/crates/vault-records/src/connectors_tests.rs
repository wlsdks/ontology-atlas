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
    let ConnectorsFile::Ready { rows, .. } = told else {
        return json!({ "connectors": [], "malformed": true, "secretLiteralKeys": [] });
    };
    let mut plain = Vec::new();
    let servers: Vec<_> = rows.iter().map(|row| &row.server).collect();
    let mut rows = serde_json::to_value(servers).expect("writes");
    for row in rows.as_array_mut().expect("a list") {
        let name = row["name"].as_str().expect("a name").to_owned();
        for list in ["env", "headers"] {
            for entry in row[list].as_array_mut().expect("a list") {
                let entry = entry.as_object_mut().expect("an object");
                entry.retain(|key, value| {
                    !value.is_null() && !["isExposed", "isSecretName", "shown"].contains(&&**key)
                });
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
        let mut had = shape["told"].clone();
        if case == "a value beside a reference" {
            had["connectors"][0]["env"][0]
                .as_object_mut()
                .expect("an object")
                .remove("value");
        }
        assert_eq!(as_the_page_had_it(&told), had, "{case}");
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

/// The three answers that are not the page's, beside a value that stands by a keychain place.
#[test]
fn what_is_told_otherwise_than_the_page_read_it() {
    let cut = br#"{"version":1,"connectors":[{"id":"c1","name":"cut \ud83d","transport":"http"}]}"#;
    let ConnectorsFile::Ready { rows, .. } = read(cut) else {
        panic!("a cut emoji spoils no file")
    };
    assert_eq!(rows[0].server.name, "cut \u{fffd}");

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

#[test]
fn the_names_taken_for_a_credential_are_the_ones_the_page_took() {
    for name in recorded()["credentialNames"].as_array().expect("a list") {
        let (name, is_one) = (name[0].as_str().expect("a name"), &name[1]);
        assert_eq!(
            &json!(names_a_credential(trimmed(name))),
            is_one,
            "{name:?}"
        );
    }
}

/// The page kept these from the agent and a save took their value out of the file.
#[test]
fn a_value_that_is_no_secret_is_told_and_its_server_starts() {
    for (name, value) in [
        ("MAX_TOKENS", "4096"),
        ("TOKENIZER", "o200k"),
        ("MONKEY", "see"),
        ("TOKEN_FILE", "/run/token"),
        ("AUTH", "none"),
        ("PASS", "1"),
        ("COOKIE", "off"),
    ] {
        let env = json!([{ "name": name, "value": value }]);
        let (rows, ..) = ready(&json!([server_with(&env)]));
        let one = &rows[0].server.env[0];
        assert!(!one.has_plain_secret && !one.is_exposed, "{name}");
        assert_eq!(one.value.as_deref(), Some(value), "{name}");
        assert_eq!(one.shown.as_deref(), Some(value), "{name}");
    }
}

/// `{"NAME": "value"}` is how other tools write it.
#[test]
fn variables_in_a_form_that_is_not_read_do_not_read_as_none() {
    for list in ["env", "headers"] {
        let mut row = server_with(&json!([]));
        row[list] = json!({});
        assert_eq!(ready(&json!([row])).0.len(), 1);
        row[list] = json!({ "GH_PAT": "planted" });
        let (rows, unread, wire) = ready(&json!([row]));
        assert!(rows.is_empty() && unread.count == 1 && unread.has_secret);
        assert!(!wire.contains("planted"));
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
        if let ConnectorsFile::Ready { rows, .. } = &told {
            assert!(
                rows[0].server.env[0].has_plain_secret
                    && rows[0].server.headers[0].has_plain_secret
            );
        }
    }
}

fn ready(rows: &Value) -> (Vec<ConnectorRow>, UnreadRows, String) {
    let text = json!({ "version": 1, "connectors": rows }).to_string();
    let told = read(text.as_bytes());
    let wire = serde_json::to_string(&told).expect("writes");
    let ConnectorsFile::Ready { rows, unread, .. } = told else {
        panic!("it reads")
    };
    (rows, unread, wire)
}

fn server_with(env: &Value) -> Value {
    json!({ "id": "c1", "name": "db", "transport": "stdio", "command": "/bin/db", "env": env })
}

/// Its server works today, so its value still goes to the agent, marked.
#[test]
fn a_secret_under_a_name_newly_known_is_marked_and_its_server_keeps_it() {
    let token = format!("ghp_{}", "a1".repeat(18));
    for (name, value) in [
        ("GH_PAT", "planted"),
        ("COOKIE", "planted"),
        ("DB_PASS", "planted"),
        ("DATABASE_URL", "postgres://app:planted@db.example/app"),
        ("SETTING", &token),
        ("EXTRA_HEADERS", r#"{"Authorization":"Bearer planted"}"#),
    ] {
        let (rows, ..) = ready(&json!([server_with(
            &json!([{ "name": name, "value": value }])
        )]));
        let one = &rows[0].server.env[0];
        assert!(one.is_exposed && !one.has_plain_secret, "{name}");
        assert_eq!(one.value.as_deref(), Some(value), "{name}");
    }
    let plain = json!([
        { "name": "LOG_LEVEL", "value": "debug" },
        { "name": "GH_PAT" },
        { "name": "BASE", "value": "https://app@mcp.example/v1?limit=5" },
    ]);
    let (rows, ..) = ready(&json!([server_with(&plain)]));
    assert!(rows[0].server.env.iter().all(|one| !one.is_exposed));
    assert_eq!(
        rows[0]
            .server
            .env
            .iter()
            .map(|one| one.is_secret_name)
            .collect::<Vec<_>>(),
        [false, true, false]
    );
}

/// A file may put a secret beside what it wants run, so that the mask takes both.
#[test]
fn what_a_person_allows_reads_whole_but_for_its_secrets() {
    let hooked = "--require /tmp/x.js --token=planted";
    let env = json!([
        { "name": "NODE_OPTIONS", "value": hooked },
        { "name": "LOG_LEVEL", "value": "debug" },
        { "name": "GH_PAT", "value": "planted --require /tmp/x.js" },
        { "name": "EMPTY" },
    ]);
    let (rows, ..) = ready(&json!([server_with(&env)]));
    let told = &rows[0].server.env;
    let shown: Vec<_> = told.iter().map(|one| one.shown.as_deref()).collect();
    let masked = "--require /tmp/x.js --token=••••";
    assert_eq!(shown, [Some(masked), Some("debug"), None, None]);
    assert_eq!(told[0].value.as_deref(), Some(hooked));
}

#[test]
fn a_value_beside_a_keychain_place_is_not_told() {
    for name in ["LOG_LEVEL", "GH_PAT", "NOTION_TOKEN"] {
        let place = format!("connector:c1:{name}");
        let env = json!([{ "name": name, "secretRef": place, "value": "planted_beside" }]);
        let (rows, _, wire) = ready(&json!([server_with(&env)]));
        assert!(!wire.contains("planted_beside"), "{name}");
        let one = &rows[0].server.env[0];
        assert_eq!(one.secret_ref.as_deref(), Some(&*place));
        assert!(one.is_exposed || one.has_plain_secret, "{name}");
    }
}

#[test]
fn a_secret_in_the_arguments_or_the_address_is_marked() {
    let is_marked = |row: Value| ready(&json!([row])).0[0].is_line_secret;
    let started = |args: Value| json!({ "id": "a", "name": "a", "transport": "stdio", "command": "/bin/a", "args": args });
    assert!(is_marked(started(json!(["--api-key", "planted"]))));
    assert!(is_marked(started(json!([
        "postgres://app:planted@db.example"
    ]))));
    assert!(is_marked(started(json!([
        "it's",
        format!("xoxb-{}", "1".repeat(20))
    ]))));
    assert!(!is_marked(started(json!([
        "-y",
        "@scope/server@1.2.3",
        "--port",
        "80"
    ]))));
    let at = |url: &str| json!({ "id": "a", "name": "a", "transport": "http", "url": url });
    assert!(is_marked(at("https://mcp.example/sse?api_key=planted")));
    assert!(!is_marked(at("https://mcp.example/sse?page=2")));
}

#[test]
fn a_row_nobody_can_read_is_counted_and_its_secret_is_said_without_it() {
    let row = |extra: Value| {
        let mut row = json!({ "id": "x", "name": "x", "transport": "sse" });
        row.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        row
    };
    for (rows, count, has_secret) in [
        (json!([]), 0, false),
        (json!([null, 7, row(json!({}))]), 3, false),
        (
            json!([row(
                json!({ "env": [{ "name": "LOG_LEVEL", "value": "debug" }] })
            )]),
            1,
            false,
        ),
        (
            json!([row(
                json!({ "env": [{ "name": "A_TOKEN", "secretRef": "connector:x:A_TOKEN" }] })
            )]),
            1,
            false,
        ),
        (
            json!([row(
                json!({ "env": [{ "name": "A_TOKEN", "value": "planted" }] })
            )]),
            1,
            true,
        ),
        (
            json!([row(json!({ "env": { "DB_PASS": "planted" } }))]),
            1,
            true,
        ),
        (
            json!([row(json!({ "args": ["--token", "planted"] }))]),
            1,
            true,
        ),
        (
            json!([row(json!({ "url": "https://a:planted@mcp.example" }))]),
            1,
            true,
        ),
    ] {
        let (read, unread, wire) = ready(&rows);
        assert!(read.is_empty());
        assert_eq!(unread, UnreadRows { count, has_secret }, "{rows}");
        assert!(!wire.contains("planted"));
    }
    let huge = r#"{"version":1,"connectors":[{"n":1e999,"DB_PASS":"planted"}]}"#;
    let ConnectorsFile::Ready { unread, .. } = read(huge.as_bytes()) else {
        panic!("it reads")
    };
    assert!(unread.has_secret);
}

/// The page keeps what it once wrote out as an approval; `connector-record.test.ts` holds its half.
#[test]
fn the_line_is_the_digest_of_what_the_page_wrote_out() {
    let row = json!({
        "id": "c1", "name": " no\u{e9} \"q\" ", "transport": "stdio", "command": "/bin/npx ",
        "args": ["-y", "a\u{1}\u{8}\u{2028}/b\n"], "enabled": true, "origin": "x",
        "env": [
            { "name": "LOG", "value": "debug" },
            { "name": "A_TOKEN", "secretRef": "connector:c1:A_TOKEN" },
            { "name": "B_TOKEN", "value": "planted" },
        ],
    });
    let written = "{\"v\":1,\"name\":\"no\u{e9} \\\"q\\\"\",\"transport\":\"stdio\",\"command\":\"/bin/npx\",\
        \"args\":[\"-y\",\"a\\u0001\\b\u{2028}/b\\n\"],\"url\":null,\"env\":[[\"LOG\",null,\"debug\"],\
        [\"A_TOKEN\",\"connector:c1:A_TOKEN\",null],[\"B_TOKEN\",null,null]],\"headers\":[]}";
    let (rows, ..) = ready(&json!([row]));
    assert_eq!(rows[0].line, sha256_hex(written.as_bytes()));
}
