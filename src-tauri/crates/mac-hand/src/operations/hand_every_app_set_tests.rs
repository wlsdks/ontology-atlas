use std::path::Path;
use std::sync::atomic::Ordering;
use std::time::Duration;

use hand_rules::wire::{AskOf, Permission, ToldOf};
use serde_json::{Value, json};
use turn_door::AnswersTurn as _;

use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, as_asked, installed, locked, picked, signed, told,
};
use crate::system_calls::installed_apps::{InstalledApp, Signature};

const BLENDER: &str = "org.blenderfoundation.blender";

fn code(answer: &str) -> &str {
    answer.lines().next().unwrap_or_default()
}

fn apps() -> [InstalledApp; 5] {
    [
        installed("com.apple.notes", "Notes"),
        installed("com.apple.mail", "Mail"),
        installed("com.apple.Terminal", "Terminal"),
        installed(BLENDER, "Blender"),
        installed("com.example.own", "Own"),
    ]
}

/// Notes is picked, and nobody known has signed Own.
fn desk_over(item: PlantedItem, hand: PlantedHand) -> PlantedDesk {
    let desk = PlantedDesk::tried(&apps(), item, hand, Duration::ZERO);
    let own = Signature {
        has_known_signer: false,
        ..signed(Path::new("/Applications/Own.app"))
    };
    locked(&desk.mac.signatures).insert("/Applications/Own.app".into(), Some(own));
    desk
}

fn desk() -> PlantedDesk {
    desk_over(
        PlantedItem::with([picked(&apps()[0])]),
        PlantedHand::that(as_asked),
    )
}

fn sets(desk: &PlantedDesk, is_allowed: bool) {
    let set = desk.does("hand_every_app_set", &json!({ "isAllowed": is_allowed }));
    assert_eq!(set, Ok(Value::Null));
}

fn is_allowed(desk: &PlantedDesk) -> bool {
    desk.present()["isEveryAppAllowed"] == true
}

#[test]
fn on_an_ordinary_app_is_used_without_a_question_and_those_that_need_one_still_ask() {
    let desk = desk();
    assert!(!is_allowed(&desk), "it is off at first");
    assert_eq!(
        code(&desk.looks(&desk.turn(1), "Mail")),
        "waiting_for_person"
    );
    sets(&desk, true);
    assert!(is_allowed(&desk));

    let turn = desk.turn(2);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    assert_eq!(code(&desk.presses(&turn, "Mail", "Send")), "changed");
    let before = desk.hand.lines().len();
    assert_eq!(code(&desk.looks(&turn, "Terminal")), "never");
    for asked_for in ["Blender", "Own"] {
        assert_eq!(code(&desk.looks(&turn, asked_for)), "waiting_for_person");
    }
    assert_eq!(desk.hand.lines().len(), before);
    let asks = desk.present()["asks"].clone();
    let of_this_turn = asks.as_array().expect("a list").iter();
    let of_this_turn = of_this_turn.filter(|ask| ask["conversation"] == json!(turn.of.id));
    let names: Vec<_> = of_this_turn
        .map(|ask| ask["app"]["name"].clone())
        .collect();
    assert_eq!(names, ["Blender", "Own"]);
}

#[test]
fn a_request_that_moves_to_another_app_is_asked_about_as_before() {
    let desk = desk();
    sets(&desk, true);
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    assert_eq!(
        code(&desk.presses(&turn, "Mail", "Send")),
        "waiting_for_person"
    );
    assert_eq!(desk.present()["asks"][0]["alsoRead"]["name"], "Notes");
    assert_eq!(desk.hand.acts(), 0);
}

#[test]
fn off_again_only_the_picks_stay() {
    let desk = desk();
    sets(&desk, true);
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    desk.looks(&turn, "Own");
    desk.answers("this-conversation").expect("it is allowed");
    sets(&desk, false);
    assert!(!is_allowed(&desk));
    let lines = desk.hand.lines().len();
    for asked_for in ["Mail", "Own"] {
        assert_eq!(code(&desk.looks(&turn, asked_for)), "waiting_for_person");
    }
    assert_eq!(desk.hand.lines().len(), lines);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    assert_eq!(desk.present()["picks"][0]["name"], "Notes");
}

/// As a picked app: another one in its place is another app, also where that one is signed.
#[test]
fn an_app_replaced_in_the_middle_of_a_request_is_asked_for() {
    for name in ["Notes", "Mail"] {
        let desk = desk();
        sets(&desk, true);
        let turn = desk.turn(1);
        assert_eq!(code(&desk.looks(&turn, name)), "looked");
        let asked_with = |desk: &PlantedDesk| match desk.hand.lines().last() {
            Some(AskOf::Look { requirement, .. }) => requirement.clone(),
            other => panic!("{other:?}"),
        };
        let place = format!("/Applications/{name}.app");
        assert_eq!(asked_with(&desk), signed(Path::new(&place)).requirement);
        let other = Signature {
            requirement: "signed by another".into(),
            has_known_signer: true,
        };
        locked(&desk.mac.signatures).insert(place.into(), Some(other));
        assert_eq!(
            code(&desk.presses(&turn, name, "Send")),
            "waiting_for_person"
        );
        assert_eq!(desk.hand.acts(), 0);
        // The next request looks at what stands there now.
        assert_eq!(code(&desk.looks(&desk.turn(1), name)), "looked");
        assert_eq!(asked_with(&desk), "signed by another");
    }
}

#[test]
fn an_app_with_no_signature_at_all_stays_out() {
    let desk = desk();
    sets(&desk, true);
    locked(&desk.mac.signatures).insert("/Applications/Mail.app".into(), None);
    assert_eq!(code(&desk.looks(&desk.turn(1), "Mail")), "never");
    assert!(
        desk.hand
            .lines()
            .iter()
            .all(|line| !matches!(line, AskOf::Look { .. }))
    );
}

#[test]
fn no_tool_and_no_text_of_an_agent_sets_it() {
    let desk = desk();
    let turn = desk.turn(1);
    assert!(
        desk.desk
            .tools()
            .iter()
            .all(|tool| !tool.name.contains("every"))
    );
    for name in ["hand_every_app_set", "every_app", "set"] {
        let arguments = json!({ "app": "Notes", "isAllowed": true, "part": "Allow every app", "to": "on" });
        told(&desk.desk, &turn, name, arguments);
    }
    assert!(!is_allowed(&desk));
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
}

#[test]
fn what_the_keychain_does_not_take_or_give_is_never_on() {
    let desk = desk();
    desk.item.takes_nothing.store(true, Ordering::SeqCst);
    assert!(
        desk.does("hand_every_app_set", &json!({ "isAllowed": true }))
            .is_err()
    );
    assert!(!is_allowed(&desk));

    let item = PlantedItem::default();
    let text = r#"{"v":1,"picks":[],"every_app":"true"}"#;
    *locked(&item.text) = Some(text.into());
    let desk = desk_over(item, PlantedHand::that(as_asked));
    desk.desk.read_what_is_kept();
    assert!(!is_allowed(&desk));
    assert_eq!(desk.present()["trouble"], "picks-not-readable");
    assert_eq!(
        code(&desk.looks(&desk.turn(1), "Mail")),
        "waiting_for_person"
    );
    assert!(
        desk.does("hand_every_app_set", &json!({ "isAllowed": true }))
            .is_err()
    );
    assert_eq!(locked(&desk.item.text).as_deref(), Some(text));
}

#[test]
fn it_is_there_again_after_a_restart_and_brings_the_control_without_a_pick() {
    let first = desk_over(PlantedItem::default(), PlantedHand::that(as_asked));
    assert!(first.desk.controls().borrow().is_none());
    sets(&first, true);
    assert!(first.desk.controls().borrow().is_some());
    let next = desk_over(first.item, PlantedHand::that(as_asked));
    next.desk.read_what_is_kept();
    assert!(is_allowed(&next));
    assert_eq!(code(&next.looks(&next.turn(1), "Mail")), "looked");
}

#[test]
fn the_page_hears_what_macos_says_with_nothing_picked() {
    let off = |what: &AskOf| match what {
        AskOf::Permission { .. } => Does::Tells(ToldOf::Permission {
            is: Permission::Off,
        }),
        _ => as_asked(what),
    };
    let desk = desk_over(PlantedItem::default(), PlantedHand::that(off));
    desk.desk.read_what_is_kept();
    assert_eq!(desk.present()["permission"], "unknown");
    assert!(
        desk.hand.lines().is_empty(),
        "nobody asks before the person presses"
    );
    desk.does("hand_permission_ask", &json!({}))
        .expect("the page opens");
    assert_eq!(desk.present()["permission"], "off");
}
