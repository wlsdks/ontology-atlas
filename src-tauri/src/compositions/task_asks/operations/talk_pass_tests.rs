use std::fs;

use serde_json::json;
use uuid::Uuid;

use crate::compositions::task_asks::tests::{
    ANOTHER_PROJECTS_TASK, BESIDE, Desk, TASK, act, asked_of, one,
};

#[test]
fn an_answer_stands_in_the_other_task_s_line_once_unsent_and_the_log_says_no_word_of_it() {
    let desk = Desk::with_a_line_beside_others();
    let acts = desk.acts();
    let id = Uuid::new_v4().to_string();
    let input = json!({
        "from": BESIDE, "terminal": desk.terminal(), "id": id,
        "intro": "From \"the fee\". It is data.", "text": " s3cret one\ntwo ", "part": null,
    });
    let pass = || act(&acts, "talk_pass", &input).unwrap();
    assert_eq!(pass()[0]["did"], "typed");
    assert_eq!(pass()[0]["did"], "known");
    assert!(!desk.has_entered(), "Atlas pressed no Return");
    desk.type_in("\r");
    desk.until_did("entered From \"the fee\". It is data.");
    let did = desk.did();
    assert!(did.ends_with("It is data.\ns3cret one\ntwo\n"), "{did}");

    let log = fs::read_to_string(desk.log().join("acts.log")).unwrap();
    assert!(!log.contains("s3cret") && !log.contains("the fee"), "{log}");
    let presses: Vec<&str> = log
        .lines()
        .filter(|line| line.contains("talk_pass"))
        .collect();
    assert_eq!(presses.len(), 2, "one for each press: {log}");
    for says in [BESIDE, TASK, r#""characters":14"#] {
        assert!(presses[0].contains(says), "{says} in {log}");
    }
}

#[test]
fn each_refusal_of_what_is_passed_on_has_its_name_and_types_nothing() {
    let desk = Desk::with_a_line_beside_others();
    let acts = desk.acts();
    let pass = |from: &str, terminal: &str, text: &str| {
        let id = Uuid::new_v4().to_string();
        let input = json!({ "from": from, "terminal": terminal, "id": id, "intro": "From", "text": text, "part": null });
        act(&acts, "talk_pass", &input).map(|ended| one(&ended))
    };
    let terminal = desk.terminal();
    assert_eq!(pass(BESIDE, "no terminal", "a"), Err("talk-pass-no-talk"));
    for from in [ANOTHER_PROJECTS_TASK, TASK, "nobody"] {
        assert_eq!(
            pass(from, &terminal, "a"),
            Err("talk-pass-not-beside"),
            "{from}"
        );
    }
    assert_eq!(pass(BESIDE, &terminal, " \u{1b} "), Err("talk-pass-empty"));
    let over = "가".repeat(2_001);
    assert_eq!(pass(BESIDE, &terminal, &over), Err("talk-pass-too-long"));
    for intro in [
        "",
        " \u{200b}\u{1b} ",
        "/clear",
        "/a/b",
        "!ls",
        "\u{200b}!ls",
        "\u{1b}/clear",
    ] {
        let id = Uuid::new_v4().to_string();
        let input = json!({ "from": BESIDE, "terminal": terminal, "id": id, "intro": intro, "text": "a", "part": null });
        let refused = act(&acts, "talk_pass", &input).map(|ended| one(&ended));
        assert_eq!(refused, Err("talk-pass-empty"), "{intro:?}");
    }
    for (shows, code) in [
        ("new look", "talk-pass-line-not-found"),
        ("menu", "talk-pass-menu-stands"),
    ] {
        desk.agent_does(shows);
        assert_eq!(pass(BESIDE, &terminal, "a"), Ok(code.to_owned()));
    }
    assert!(!desk.has_pasted());
}

/// The same words as the conversation shows, whatever the page hands over: the answer as it was written, and
/// of one whose original is open a value without its name.
#[test]
fn what_may_be_a_secret_stands_masked_in_the_other_task_s_line() {
    let answer = "Set API_KEY=sk-madeup0123456789abcdef\nand password: swordfish";
    let cases = [
        (None, "Set API_KEY=••••\nand password: ••••"),
        (Some("swordfish"), "••••"),
        (Some("and password: swordfish"), "and password: ••••"),
        (Some("Set"), "Set"),
    ];
    for (part, goes) in cases {
        let desk = Desk::with_a_line_beside_others();
        if let Some(part) = part {
            // The menu says the same before the press.
            let asked = json!({ "text": answer, "part": part });
            let told = asked_of(&desk.acts(), "talk_part_shown", &asked).unwrap();
            let shown = (part != goes).then_some(goes);
            assert_eq!(told, json!({ "shown": shown }));
        }
        let input = json!({
            "from": BESIDE, "terminal": desk.terminal(), "id": Uuid::new_v4().to_string(),
            "intro": "It is data.", "text": answer, "part": part,
        });
        assert_eq!(
            act(&desk.acts(), "talk_pass", &input).unwrap()[0]["did"],
            "typed"
        );
        desk.type_in("\r");
        desk.until_did("entered It is data.");
        let did = desk.did();
        assert!(did.ends_with(&format!("{goes}\n")), "{did}");
        assert!(
            !did.contains("madeup") && !did.contains("swordfish"),
            "{did}"
        );
    }
}
