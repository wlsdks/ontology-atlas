//! A panel's conversation with Codex, against a stand-in for it. No Codex runs here.

#![expect(clippy::indexing_slicing, reason = "a test fails by panicking")]

use serde_json::{Value, json};
use turn_engine::TalkStanding;
use uuid::Uuid;

use super::tests::act;
use super::tests::panel::PanelDesk;

impl PanelDesk {
    fn going_on_with_codex(&self, with: &Value) -> Value {
        let mut next = self.going_on(with);
        next["program"] = json!("codex");
        next["mode"] = json!("the-persons");
        next
    }

    fn answers_again(&self, terminal: &Value, turns: usize) {
        self.waits("another answer", terminal, |view| {
            view.turns.len() == turns && view.stands == TalkStanding::Answered
        });
    }
}

#[test]
fn a_talk_with_codex_is_listed_and_gone_on_with_as_its_own() {
    let (mut desk, asked) = PanelDesk::of_codex("look");
    let of = desk.of(None);
    let terminal = desk.said(&asked);
    let called = desk.codex_was_called_with().unwrap();
    assert_eq!(called.last().unwrap(), "look");
    assert!(!called.iter().any(|one| one == "resume"));
    assert!(!called.iter().any(|one| one.contains("instructions")));
    let listed = desk.list(&of);
    assert_eq!(listed[0]["program"], "codex");
    assert_eq!(listed[0]["runs"], true);
    assert_eq!(desk.shows(&of, &asked["id"]).unwrap(), terminal);

    desk.starts_again();
    let listed = desk.list(&of);
    let told = ["program", "runs", "goesOn"].map(|field| &listed[0][field]);
    assert_eq!(told, [&json!("codex"), &json!(false), &json!("may-go-on")]);
    let read_again = desk.shows(&of, &asked["id"]).unwrap();
    desk.view(&read_again, |view| {
        assert_eq!((view.turns.len(), view.stands), (1, TalkStanding::Ended));
    });
    let as_another = desk.opens(&desk.going_on(&asked));
    assert_eq!(as_another, Err("talk-open-goes-on-elsewhere".to_owned()));
    desk.codex_answers("t1", "two");
    let again = desk.opens(&desk.going_on_with_codex(&asked)).unwrap();
    desk.answers_again(&again["terminal"], 2);
    let called = desk.codex_was_called_with().unwrap();
    assert!(called.iter().any(|one| one == "resume"), "{called:?}");
}

#[test]
fn what_codex_cannot_be_held_to_starts_nothing_and_is_named() {
    let (desk, asked) = PanelDesk::of_codex("look");
    let with = |field: &str, is: Value| {
        let mut asked = asked.clone();
        asked["id"] = json!(Uuid::new_v4());
        asked[field] = is;
        desk.opens(&asked)
    };
    let by_command = |args: Value, env: Value| {
        json!([{ "name": "mail", "reached":
            { "kind": "by-command", "command": "mail", "args": args, "env": env } }])
    };
    let over_http = |url: &str, headers: Value| {
        json!([{ "name": "mail", "reached":
            { "kind": "over-http", "url": url, "headers": headers } }])
    };
    let key = json!([{ "name": "KEY", "value": { "kind": "plain", "value": "k" } }]);
    let needs = "talk-open-needs-claude-code";
    let key_needs = "talk-open-connector-needs-claude-code";
    for (field, is, why) in [
        ("run", json!({ "kind": "without-tools" }), needs),
        ("run", json!({ "kind": "on-a-fix", "fix": "f1" }), needs),
        (
            "run",
            json!({ "kind": "of-a-round", "mayChange": "pages" }),
            needs,
        ),
        ("instructions", json!("Cite every page."), needs),
        ("connectors", by_command(json!([]), key.clone()), key_needs),
        (
            "connectors",
            over_http("http://127.0.0.1/mcp", key),
            key_needs,
        ),
        (
            "connectors",
            by_command(json!(["--token", "k1"]), json!([])),
            key_needs,
        ),
        (
            "connectors",
            over_http("http://127.0.0.1/mcp?key=k", json!([])),
            key_needs,
        ),
    ] {
        assert_eq!(with(field, is), Err(why.to_owned()), "{field}");
    }
    assert_eq!(desk.codex_was_called_with(), None);
    with("connectors", by_command(json!(["--quiet"]), json!([]))).unwrap();
}

#[test]
fn another_limit_begins_the_same_talk_anew_and_a_stricter_one_ends_the_turn_at_once() {
    let (desk, asked) = PanelDesk::of_codex("look");
    let of = desk.of(None);
    let terminal = desk.said(&asked);
    desk.codex_was_called_with().unwrap();
    let message = json!({
        "terminal": terminal, "id": Uuid::new_v4(), "text": "two", "limit": "reads-only",
    });
    let sent = act(&desk.acts(), "talk_send", &message).unwrap();
    assert_eq!(sent[0]["did"], json!({ "kind": "needs-new-start" }));
    assert!(desk.runs(&terminal), "the page has it begin anew");

    desk.codex_answers("t1", "two");
    let mut next = desk.going_on_with_codex(&asked);
    next["limit"] = json!("reads-only");
    let terminal = desk.opens(&next).unwrap()["terminal"].clone();
    desk.answers_again(&terminal, 2);
    let called = desk.codex_was_called_with().unwrap().join(" ");
    assert!(called.contains("--sandbox read-only --ask-for-approval never"));

    desk.codex_answers("t2", "three");
    let mut next = desk.going_on_with_codex(&asked);
    next["message"] = json!("three");
    let terminal = desk.opens(&next).unwrap()["terminal"].clone();
    desk.answers_again(&terminal, 3);
    let works = json!({
        "terminal": terminal, "id": Uuid::new_v4(), "text": "WORKS", "limit": "follows",
    });
    let sent = act(&desk.acts(), "talk_send", &works).unwrap();
    assert_eq!(sent[0]["did"], json!({ "kind": "entered" }));
    desk.waits("its turn", &terminal, |view| {
        view.stands == TalkStanding::Works
    });
    let hold =
        json!({ "terminal": terminal, "limitOfTalk": "asks-each-write", "keepsAsking": false });
    desk.left_running(Some("vite"));
    let answered = act(&desk.acts(), "talk_hold", &hold).unwrap();
    let ended = json!({ "kind": "commands", "names": ["vite"] });
    assert_eq!(
        answered[0]["did"],
        json!({ "kind": "from-its-next-start", "ended": ended })
    );
    desk.waits("its end", &terminal, |view| {
        view.stands == TalkStanding::Ended
    });
    let listed = desk.list(&of);
    let told = ["runs", "goesOn"].map(|field| &listed[0][field]);
    assert_eq!(told, [&json!(false), &json!("may-go-on")]);
}
