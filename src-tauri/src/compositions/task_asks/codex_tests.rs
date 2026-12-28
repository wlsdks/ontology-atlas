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
fn a_model_the_account_lacks_is_never_what_a_talk_begins_or_goes_on_with() {
    let (desk, asked) = PanelDesk::of_codex("look");
    let model_of = |desk: &PanelDesk| {
        let called = desk.codex_was_called_with().unwrap();
        let named = called.iter().position(|word| word == "--model");
        named.map(|at| called[at + 1].clone())
    };
    let stands_in = json!({ "wanted": "astra", "id": "luna", "name": "LUNA" });
    desk.codex_settings_name("astra");
    let opened = desk.opens(&asked).unwrap();
    assert_eq!(opened["standsIn"], stands_in);
    desk.waits("its answer", &opened["terminal"], |view| {
        view.stands == TalkStanding::Answered
    });
    assert_eq!(model_of(&desk).as_deref(), Some("luna"));

    // It would go on with the model it ran on, whatever the settings name by now.
    desk.codex_settings_name("small");
    desk.codex_answers("t1", "two");
    let again = desk.opens(&desk.going_on_with_codex(&asked)).unwrap();
    assert_eq!(again["standsIn"]["wanted"], "gpt-5.6");
    desk.answers_again(&again["terminal"], 2);
    assert_eq!(model_of(&desk).as_deref(), Some("luna"));
    desk.codex_answers("t2", "look");

    // One the account has is the person's to pick, and is left to their settings where they picked none. One
    // picked for another account gives way as well.
    let of_another = json!({ "wanted": "terra", "id": "luna", "name": "LUNA" });
    for (picked, named, is_called, stands_in) in [
        (json!("small"), "astra", Some("small"), Value::Null),
        (Value::Null, "small", None, Value::Null),
        (json!("terra"), "small", Some("luna"), of_another),
    ] {
        desk.codex_settings_name(named);
        let mut another = asked.clone();
        another["id"] = json!(Uuid::new_v4());
        another["model"] = picked;
        let opened = desk.opens(&another).unwrap();
        assert_eq!(opened["standsIn"], stands_in);
        desk.waits("its answer", &opened["terminal"], |view| {
            view.stands == TalkStanding::Answered
        });
        assert_eq!(model_of(&desk).as_deref(), is_called);
    }
}

#[test]
fn how_long_a_model_thinks_is_named_where_it_can_and_left_out_where_it_cannot() {
    let (desk, asked) = PanelDesk::of_codex("look");
    desk.codex_settings_name("luna");
    for (effort, is_called) in [
        ("high", Some("--config=model_reasoning_effort=\"high\"")),
        ("xhigh", None),
    ] {
        let mut another = asked.clone();
        another["id"] = json!(Uuid::new_v4());
        another["model"] = json!("small");
        another["effort"] = json!(effort);
        let opened = desk.opens(&another).unwrap();
        desk.waits("its answer", &opened["terminal"], |view| {
            view.stands == TalkStanding::Answered
        });
        let called = desk.codex_was_called_with().unwrap();
        let named = called
            .iter()
            .find(|word| word.contains("model_reasoning_effort"));
        assert_eq!(named.map(String::as_str), is_called);
    }
    let mut no_word = asked;
    no_word["effort"] = json!("high\" x");
    desk.opens(&no_word).unwrap_err();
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
        desk.has_connectors(&[
            json!({ "name": "mail", "command": "/bin/mail", "args": args, "env": env }),
        ])
    };
    let over_http = |url: &str, headers: Value| {
        desk.has_connectors(&[
            json!({ "name": "mail", "transport": "http", "url": url, "headers": headers }),
        ])
    };
    let key = json!([{ "name": "MODE", "value": "k" }]);
    let needs = "talk-open-needs-claude-code";
    let key_needs = "talk-open-connector-needs-claude-code";
    for (field, is) in [
        ("run", json!({ "kind": "without-tools" })),
        ("run", json!({ "kind": "on-a-fix", "fix": "f1" })),
        ("run", json!({ "kind": "of-a-round", "mayChange": "pages" })),
        ("instructions", json!("Cite every page.")),
    ] {
        assert_eq!(with(field, is), Err(needs.to_owned()), "{field}");
    }
    let refused = |connectors: Value| {
        let said = format!("{connectors}");
        assert_eq!(
            with("connectors", connectors),
            Err(key_needs.to_owned()),
            "{said}"
        );
    };
    refused(by_command(json!([]), key.clone()));
    refused(over_http("http://127.0.0.1/mcp", key));
    refused(by_command(json!(["--token", "k1"]), json!([])));
    refused(over_http("http://127.0.0.1/mcp?key=k", json!([])));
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
