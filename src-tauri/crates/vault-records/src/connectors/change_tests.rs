use serde_json::{Value, json};

use super::super::tests::{read, recorded};
use super::*;

/// A server as the page holds one, where what is not there is left out.
fn connector(row: &Value) -> Connector {
    let text = json!({ "version": 1, "connectors": [row] }).to_string();
    match read(text.as_bytes()) {
        ConnectorsFile::Ready { mut rows, .. } => rows.remove(0).server,
        told => panic!("{told:?}"),
    }
}

fn servers(text: &str) -> Vec<Connector> {
    match read(text.as_bytes()) {
        ConnectorsFile::Ready { rows, .. } => rows.into_iter().map(|row| row.server).collect(),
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

/// The change on the row of its id as the file has it now, which is what the screen shows.
fn changed(
    held: Option<&[u8]>,
    change: &ConnectorChange,
) -> Result<Option<String>, ConnectorsRefused> {
    let id = match change {
        ConnectorChange::Save(server) => &server.id,
        ConnectorChange::Remove { id }
        | ConnectorChange::Rename { id, .. }
        | ConnectorChange::Switch { id, .. } => id,
    };
    let shown = match ConnectorsFile::of(held) {
        ConnectorsFile::Ready { rows, .. } => rows.into_iter().find(|row| row.server.id == *id),
        _ => None,
    };
    super::changed(held, change, shown.map(|row| row.version).as_deref())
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
        is_exposed: false,
        is_secret_name: true,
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

/// The page is not told the token, so a rename made of a whole save would take it out of the file.
#[test]
fn a_rename_changes_the_name_of_the_row_shown_and_nothing_else() {
    let rename = |id: &str, name: &str| ConnectorChange::Rename {
        id: ConnectorId(id.into()),
        name: name.into(),
    };
    let row = r#"{"id":"c1","name":"gh","transport":"stdio","command":"/bin/x","env":[{"name":"GITHUB_TOKEN","value":"planted"}],"enabled":true,"timeout":5}"#;
    let text = format!(r#"{{"version":1,"connectors":[{row}]}}"#);
    let renamed = after(&text, &rename("c1", " notes "));
    assert_eq!(renamed, text.replace("\"gh\"", "\"notes\""));
    assert_eq!(
        changed(Some(text.as_bytes()), &rename("c1", "gh")),
        Ok(None)
    );

    let gone = super::changed(
        Some(text.as_bytes()),
        &rename("c1", "notes"),
        Some("another"),
    );
    assert_eq!(gone, Err(ConnectorsRefused::ServerChanged));
    let unknown = changed(Some(text.as_bytes()), &rename("c9", "notes"));
    assert_eq!(unknown, Err(ConnectorsRefused::ServerChanged));
}

#[test]
fn a_value_that_is_no_secret_stays_when_its_server_is_saved() {
    const HELD: &str = r#"{"version":1,"connectors":[{"id":"c1","name":"n","transport":"stdio","command":"/bin/n","args":[],"env":[{"name":"MAX_TOKENS","value":"4096"},{"name":"TOKEN_FILE","value":"/run/t"}],"headers":[],"enabled":false}]}"#;
    let [mut server] = <[Connector; 1]>::try_from(servers(HELD)).unwrap();
    server.env.push(ConnectorVariable {
        name: "AUTH".into(),
        value: Some("none".into()),
        ..server.env[0].clone()
    });
    let saved = after(HELD, &ConnectorChange::Save(server));
    for kept in [
        r#""value":"4096""#,
        r#""value":"/run/t""#,
        r#""value":"none""#,
    ] {
        assert!(saved.contains(kept), "{saved}");
    }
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

fn rows_of_file(text: &str) -> Vec<crate::connectors::ConnectorRow> {
    match read(text.as_bytes()) {
        ConnectorsFile::Ready { rows, .. } => rows,
        told => panic!("{told:?}"),
    }
}

/// Whoever changed the row since it was shown keeps what they wrote.
#[test]
fn a_server_that_is_not_the_one_shown_is_neither_saved_nor_removed() {
    let shown = rows_of_file(ODD).remove(1);
    let theirs = ODD.replace("\"enabled\":false}", "\"enabled\":true}");
    let id = shown.server.id.clone();
    let save = ConnectorChange::Save(shown.server.clone());
    let remove = ConnectorChange::Remove { id };
    let made = |held: Option<&str>, change: &ConnectorChange, shown: Option<&str>| {
        super::changed(held.map(str::as_bytes), change, shown)
    };
    let refused = Err(ConnectorsRefused::ServerChanged);
    let version = Some(&*shown.version);
    for change in [&save, &remove] {
        assert_eq!(made(Some(&theirs), change, version), refused);
        assert_eq!(made(Some(ODD), change, None), refused);
        assert!(made(Some(ODD), change, version).unwrap().is_some());
    }
    let without = made(Some(ODD), &remove, version).unwrap().unwrap();
    assert_eq!(made(Some(&without), &save, version), refused);
    assert_eq!(made(None, &save, version), refused);
    assert_eq!(made(Some(&without), &remove, version), Ok(None));
    assert!(made(Some(&without), &save, None).unwrap().is_some());
}

#[test]
fn of_two_servers_with_one_id_only_the_one_shown_is_changed() {
    let text = json!({ "version": 1, "connectors": [
        { "id": "c1", "name": "first", "transport": "stdio", "command": "/bin/first" },
        { "id": "c1", "name": "second", "transport": "stdio", "command": "/bin/second" },
    ] })
    .to_string();
    let second = rows_of_file(&text).remove(1);
    let made = |change: ConnectorChange| {
        let written = super::changed(Some(text.as_bytes()), &change, Some(&second.version));
        let names = servers(&written.unwrap().unwrap())
            .into_iter()
            .map(|one| one.name);
        names.collect::<Vec<_>>()
    };
    let renamed = Connector {
        name: "third".into(),
        ..second.server.clone()
    };
    assert_eq!(made(ConnectorChange::Save(renamed)), ["first", "third"]);
    assert_eq!(
        made(ConnectorChange::Remove {
            id: second.server.id.clone()
        }),
        ["first"]
    );
}

#[test]
fn a_secret_that_stands_may_stay_and_no_new_one_is_written() {
    let text = json!({ "version": 1, "connectors": [{
        "id": "c1", "name": "db", "transport": "stdio", "command": "/bin/db",
        "env": [{ "name": "DB_PASS", "value": "stands" }, { "name": "LOG", "value": "debug" }],
    }] })
    .to_string();
    let mut server = servers(&text).remove(0);
    let save = |server: &Connector| {
        changed(
            Some(text.as_bytes()),
            &ConnectorChange::Save(server.clone()),
        )
    };

    server.env[1].value = Some("info".into());
    assert_eq!(
        save(&server).unwrap().unwrap(),
        text.replace("debug", "info")
    );
    for (at, value) in [(0, "typed"), (1, "postgres://app:typed@db.example")] {
        let mut typed = server.clone();
        typed.env[at].value = Some(value.into());
        let variables = vec![format!("db.{}", typed.env[at].name)];
        assert_eq!(
            save(&typed),
            Err(ConnectorsRefused::PlainSecret { variables })
        );
    }
    server.env[0].value = None;
    server.env[0].secret_ref = Some("connector:c1:DB_PASS".into());
    assert!(!save(&server).unwrap().unwrap().contains("stands"));
}
