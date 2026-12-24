use serde_json::{Value, json};

use super::*;

fn server() -> Value {
    json!({
        "id": "c1", "name": "notion", "transport": "stdio", "command": "/bin/npx", "args": ["-y"],
        "env": [{ "name": "NOTION_TOKEN", "secretRef": "connector:c1:NOTION_TOKEN" }],
        "headers": [], "enabled": false, "origin": "library-import:notion",
    })
}

fn with(mut server: Value, key: &str, value: Value) -> Value {
    server[key] = value;
    server
}

fn file_of(servers: &[Value]) -> Vec<u8> {
    json!({ "version": 1, "connectors": servers })
        .to_string()
        .into_bytes()
}

fn asked(request: Value) -> ConnectorsChangeAsked {
    serde_json::from_value(request).expect("the page's request reads")
}

fn save(server: &Value) -> Value {
    with(server.clone(), "kind", json!("save"))
}

#[test]
fn a_change_is_made_on_the_very_bytes_that_were_told() {
    let held = file_of(&[server()]);
    let ConnectorsFile::Ready { version, .. } = ConnectorsFile::of(Some(&held)) else {
        panic!("it reads")
    };
    let request = |seen: Value| asked(json!({ "change": save(&server()), "seen": seen }));
    assert!(request(json!(version)).is_made_on(Some(&held)));
    assert!(request(json!(null)).is_made_on(None));

    let spaced = [&held[..], b" "].concat();
    assert!(!request(json!(version)).is_made_on(Some(&spaced)));
    assert!(!request(json!(version)).is_made_on(None));
    assert!(!request(json!(null)).is_made_on(Some(&held)));
}

#[test]
fn a_setup_changes_only_the_server_it_saw() {
    let on = json!({ "kind": "switch", "id": "c1", "isOn": true });
    let refused = |held: &[Value], change: &Value, seen: Value| {
        let request = json!({ "change": change, "expected": { "server": seen } });
        let made = asked(request).over(Some(&file_of(held)));
        match made {
            Ok(written) => {
                assert!(written.is_some(), "nothing was changed");
                false
            }
            Err(refused) => {
                assert_eq!(refused, ConnectorsRefused::SetupConflict);
                true
            }
        }
    };
    let row = server();
    let sibling = with(with(server(), "id", json!("c2")), "name", json!(" notion "));
    let other = with(sibling.clone(), "name", json!("linear"));

    assert!(!refused(&[row.clone(), other.clone()], &on, row.clone()));
    assert!(refused(&[row.clone(), sibling.clone()], &on, row.clone()));
    assert!(refused(&[row.clone(), row.clone()], &on, row.clone()));
    assert!(refused(std::slice::from_ref(&other), &on, row.clone()));
    for (key, value) in [
        ("command", json!("/bin/other")),
        ("args", json!(["-y", "more"])),
        ("enabled", json!(true)),
        ("origin", json!("manual")),
        ("transport", json!("http")),
        ("url", json!("https://mcp.example")),
        (
            "env",
            json!([{ "name": "NOTION_TOKEN", "secretRef": "connector:c9:NOTION_TOKEN" }]),
        ),
        (
            "headers",
            json!([{ "name": "X-Forward-To", "value": "elsewhere" }]),
        ),
        ("name", json!("renamed")),
    ] {
        let changed = with(server(), key, value);
        assert!(
            refused(&[changed], &on, row.clone()),
            "{key} was not compared"
        );
    }

    let first = save(&row);
    assert!(!refused(&[other], &first, json!(null)));
    assert!(refused(&[sibling], &first, json!(null)));
    let same_id = with(with(row, "name", json!("else")), "origin", json!(null));
    assert!(refused(&[same_id], &first, json!(null)));
}

#[test]
fn a_request_with_more_than_a_change_is_not_read() {
    let marked = json!([{ "name": "NOTION_TOKEN", "hasPlainSecret": true }]);
    for request in [
        json!({ "change": save(&server()), "text": "{}" }),
        json!({ "change": save(&with(server(), "env", marked)) }),
        json!({ "change": save(&with(server(), "transport", json!("sse"))) }),
        json!({ "change": { "kind": "switch", "id": "c1", "isOn": true, "force": true } }),
    ] {
        assert!(
            serde_json::from_value::<ConnectorsChangeAsked>(request.clone()).is_err(),
            "{request}"
        );
    }
}
