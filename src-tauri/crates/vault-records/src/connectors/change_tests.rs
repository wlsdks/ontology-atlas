use serde_json::{Value, json};

use super::super::tests::{read, recorded};
use super::*;

/// A server as the page holds one, where what is not there is left out.
fn connector(row: &Value) -> Connector {
    let text = json!({ "version": 1, "connectors": [row] }).to_string();
    match read(text.as_bytes()) {
        ConnectorsFile::Ready { mut connectors, .. } => connectors.remove(0),
        told => panic!("{told:?}"),
    }
}

fn servers(text: &str) -> Vec<Connector> {
    match read(text.as_bytes()) {
        ConnectorsFile::Ready { connectors, .. } => connectors,
        told => panic!("{told:?}"),
    }
}

fn change_of(asked: &Value) -> ConnectorChange {
    let id = |key: &str| asked[key].as_str().map(|id| ConnectorId(id.to_owned()));
    if let Some(id) = id("remove") {
        ConnectorChange::Remove { id }
    } else if let Some(id) = id("switch") {
        let is_on = asked["on"] == true;
        ConnectorChange::Switch { id, is_on }
    } else {
        ConnectorChange::Save(connector(&asked["put"]))
    }
}

fn after(text: &str, change: &ConnectorChange) -> String {
    let written = changed(Some(text.as_bytes()), change).expect("the file reads");
    written.unwrap_or_else(|| text.to_owned())
}

/// A file only the page wrote comes out as the page's own change left it, byte for byte.
#[test]
fn a_change_writes_what_the_page_wrote() {
    let recorded = recorded();
    for step in recorded["changes"].as_array().expect("a list") {
        let before = step["before"].as_str();
        let written = changed(before.map(str::as_bytes), &change_of(&step["change"])).unwrap();
        assert_eq!(
            written.as_deref().or(before),
            step["after"].as_str(),
            "{}",
            step["case"]
        );
    }
}

/// Every place where a person, another program or another build may have left something of its own.
const ODD: &str = "\r\n{\r\n\t\"note\": \"\\u006dine\", \"version\" : 1.0,\r\n\t\"connectors\": [\r\n\t\t{\"id\":\"old\",\"name\":\"sse one\",\"transport\":\"sse\"},\r\n\t\t{ \"id\": \"c1\", \"name\": \"no\\u0074ion\", \"transport\": \"stdio\", \"command\": \"/bin/npx\",\r\n\t\t  \"args\": [\"-y\", 7, \"a\"], \"timeout\": 1e999, \"origin\": 5,\r\n\t\t  \"env\": [ { \"name\": \" LOG_LEVEL \", \"value\": \"debug\", \"why\": \"slow\" }, \"A=b\", {\"name\":\"TZ\",\"value\":\"UTC\"} ] },\r\n\t\tnull,\r\n\t\t{\"id\":\"c2\",\"name\":\"linear\",\"transport\":\"http\",\"url\":\"https://mcp.example\",\"headers\":[{\"name\":\"Authorization\",\"value\":\"planted\"}],\"enabled\":false}\r\n\t],\r\n\t\"theme\": {\"dark\":true}\r\n}\r\n\r\n";

#[test]
fn a_change_differs_only_where_it_says_so() {
    let switched = |id: &str, is_on| ConnectorChange::Switch {
        id: ConnectorId(id.into()),
        is_on,
    };
    assert_eq!(
        after(ODD, &switched("c2", true)),
        ODD.replace("\"enabled\":false", "\"enabled\":true")
    );
    assert_eq!(
        after(ODD, &switched("c1", true)),
        ODD.replace("\"UTC\"} ] }", "\"UTC\"} ],\r\n\t\t  \"enabled\": true }")
    );
    for idle in [switched("c1", false), switched("old", true)] {
        assert_eq!(changed(Some(ODD.as_bytes()), &idle), Ok(None));
    }

    let start = ODD.find("{ \"id\": \"c1\"").unwrap();
    let end = ODD.find("null,").unwrap();
    let without = format!("{}{}", &ODD[..start], &ODD[end..]);
    let remove = |id: &str| ConnectorChange::Remove {
        id: ConnectorId(id.into()),
    };
    assert_eq!(after(ODD, &remove("c1")), without);
    assert_eq!(changed(Some(ODD.as_bytes()), &remove("old")), Ok(None));
}

#[test]
fn a_saved_server_keeps_what_else_its_row_holds() {
    let mut c1 = servers(ODD).remove(0);
    assert_eq!(
        changed(Some(ODD.as_bytes()), &ConnectorChange::Save(c1.clone())),
        Ok(None)
    );

    c1.command = Some("/opt/npx".into());
    c1.args[1] = "b".into();
    c1.env[0].value = Some("info".into());
    let saved = after(ODD, &ConnectorChange::Save(c1.clone()));
    assert_eq!(
        saved,
        ODD.replace("/bin/npx", "/opt/npx")
            .replace("7, \"a\"", "7, \"b\"")
            .replace("\"debug\"", "\"info\"")
    );

    c1.env.remove(0);
    c1.env.push(ConnectorVariable {
        name: "NOTION_TOKEN".into(),
        secret_ref: Some("connector:c1:NOTION_TOKEN".into()),
        value: None,
        has_plain_secret: false,
    });
    c1.url = Some("https://mcp.example".into());
    c1.command = None;
    let saved = after(&saved, &ConnectorChange::Save(c1.clone()));
    assert_eq!(servers(&saved)[0], c1);
    for kept in [
        "\"timeout\": 1e999",
        "\"origin\": 5",
        "\"A=b\"",
        "\"theme\": {\"dark\":true}",
    ] {
        assert!(saved.contains(kept), "{kept} went: {saved}");
    }
}

/// Saving the server is how its token leaves the file; another server's stays until then.
#[test]
fn a_token_typed_by_hand_goes_when_its_own_server_is_saved() {
    let [c1, c2] = <[Connector; 2]>::try_from(servers(ODD)).unwrap();
    assert!(c2.headers[0].has_plain_secret);
    let other = ConnectorChange::Save(Connector {
        enabled: true,
        ..c1
    });
    assert!(after(ODD, &other).contains("planted"));
    let saved = after(ODD, &ConnectorChange::Save(c2));
    assert_eq!(saved, ODD.replace(",\"value\":\"planted\"", ""));
}

#[test]
fn a_file_that_does_not_read_is_not_written() {
    let change = ConnectorChange::Remove {
        id: ConnectorId("c1".into()),
    };
    let newer = include_str!("../../../../tests/fixtures/format-plus-one/connectors.json");
    let refused = |text: &[u8]| changed(Some(text), &change).unwrap_err();
    assert_eq!(refused(newer.as_bytes()), ConnectorsRefused::Newer);
    for damaged in [
        &b""[..],
        b" \n",
        b"{",
        b"[]",
        b"{\"version\":0,\"connectors\":[]}",
        b"\xff",
    ] {
        assert_eq!(refused(damaged), ConnectorsRefused::Damaged);
    }
}

#[test]
fn what_would_not_read_back_is_refused_and_no_value_is_quoted() {
    let mut c1 = servers(ODD).remove(0);
    c1.args = vec!["x".repeat(1024 * 1024)];
    let refused = |connector: &Connector, held| {
        changed(held, &ConnectorChange::Save(connector.clone())).unwrap_err()
    };
    assert_eq!(
        refused(&c1, Some(ODD.as_bytes())),
        ConnectorsRefused::TooLarge
    );
    assert_eq!(refused(&c1, None), ConnectorsRefused::TooLarge);

    c1.args.clear();
    c1.env[1].name = "API_KEY".into();
    c1.env[1].value = Some("planted".into());
    for held in [None, Some(ODD.as_bytes())] {
        let refused = refused(&c1, held);
        let variables = vec!["notion.API_KEY".to_owned()];
        assert_eq!(refused, ConnectorsRefused::PlainSecret { variables });
    }
}
