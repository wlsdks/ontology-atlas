use std::fs;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::wire::{AskOf, Permission, ToldOf};
use serde_json::{Value, json};
use turn_door::{AnswersTurn as _, Turn};

use super::StillAsked;
use crate::conversation::Refused;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, acts, as_asked, installed, locked, picked, signed,
    told,
};
use crate::system_calls::installed_apps::{InstalledApp, Signature};

const BLENDER: &str = "org.blenderfoundation.blender";
const ON: &str = "hand_every_app_on";
const OFF: &str = "hand_every_app_off";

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
    let act = if is_allowed { ON } else { OFF };
    assert_eq!(desk.does(act, &json!({})), Ok(Value::Null));
}

fn is_allowed(desk: &PlantedDesk) -> bool {
    desk.present()["everyApp"]["isAllowed"] == true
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
    let names: Vec<_> = of_this_turn.map(|ask| ask["app"]["name"].clone()).collect();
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
    for name in [ON, "every_app", "set"] {
        let arguments =
            json!({ "app": "Notes", "isAllowed": true, "part": "Allow every app", "to": "on" });
        told(&desk.desk, &turn, name, arguments);
    }
    assert!(!is_allowed(&desk));
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
}

#[test]
fn what_the_keychain_does_not_take_or_give_is_never_on() {
    let desk = desk();
    desk.item.takes_nothing.store(true, Ordering::SeqCst);
    assert!(desk.does(ON, &json!({})).is_err());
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
    assert!(desk.does(ON, &json!({})).is_err());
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

/// The keychain refuses it, and no agent hears of that.
#[test]
fn off_holds_where_the_keychain_does_not_take_it_and_the_person_can_press_again() {
    let desk = desk();
    sets(&desk, true);
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    desk.looks(&turn, "Own");
    desk.answers("this-conversation").expect("it is allowed");
    desk.item.takes_nothing.store(true, Ordering::SeqCst);
    sets(&desk, false);
    let is_not_kept = json!({ "isAllowed": false, "isKept": false });
    assert_eq!(desk.present()["everyApp"], is_not_kept);
    for asked_for in ["Mail", "Own"] {
        assert_eq!(code(&desk.looks(&turn, asked_for)), "waiting_for_person");
    }
    // Neither does a later pick bring it back, whether it is kept or not.
    assert!(desk.does("hand_pick", &json!({ "id": BLENDER })).is_err());
    desk.item.takes_nothing.store(false, Ordering::SeqCst);
    sets(&desk, false);
    let is_kept = json!({ "isAllowed": false, "isKept": true });
    assert_eq!(desk.present()["everyApp"], is_kept);
    let text = locked(&desk.item.text).clone().expect("an item");
    assert!(text.contains(r#""every_app":false"#), "{text}");
}

#[test]
fn a_pick_after_an_off_that_was_not_kept_keeps_it() {
    let desk = desk();
    sets(&desk, true);
    desk.item.takes_nothing.store(true, Ordering::SeqCst);
    sets(&desk, false);
    desk.item.takes_nothing.store(false, Ordering::SeqCst);
    desk.does("hand_pick", &json!({ "id": BLENDER }))
        .expect("it is picked");
    let is_kept = json!({ "isAllowed": false, "isKept": true });
    assert_eq!(desk.present()["everyApp"], is_kept);
    let text = locked(&desk.item.text).clone().expect("an item");
    assert!(text.contains(r#""every_app":false"#), "{text}");
}

/// macOS may ask the person about the keychain for as long as it likes.
#[test]
fn off_waits_for_no_keychain_and_needs_no_act_log() {
    let desk = desk();
    sets(&desk, true);
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    thread::scope(|scope| {
        let hangs = locked(&desk.item.asks);
        let off = scope.spawn(|| sets(&desk, false));
        let until = Instant::now() + Duration::from_secs(5);
        while is_allowed(&desk) {
            assert!(Instant::now() < until, "it waits for the keychain");
            thread::yield_now();
        }
        assert!(desk.present()["everyApp"]["isKept"].is_null());
        assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
        drop(hangs);
        off.join().expect("it ends");
    });
    assert_eq!(desk.present()["everyApp"]["isKept"], true);

    sets(&desk, true);
    let data = tempfile::tempdir().expect("a folder");
    let log = data.path().join("app");
    fs::write(&log, "a file where the folder would be").expect("a file");
    let acts = acts(
        &desk.desk,
        Door::with_log_in(log, Turns::shared_with_nobody()),
    );
    let presses = |act: &str| acts.pressed(&acts.offer(act, &json!({}))?);
    assert_eq!(
        presses(OFF).expect("it is off")[0]["isUnrecorded"],
        json!(true)
    );
    assert!(!is_allowed(&desk));
    let on = format!("{:?}", presses(ON));
    assert!(on.contains("cannot-record"), "{on}");
    assert!(!is_allowed(&desk));
}

#[test]
fn an_off_after_the_press_that_allows_every_app_goes_before_it() {
    let desk = desk();
    let before = desk.desk.board().every_app.ended();
    sets(&desk, false);
    assert_eq!(
        desk.desk.allows_every_app(before),
        Err(StillAsked::EndedAgain)
    );
    // And one that comes while the keychain takes it.
    let before = desk.desk.board().every_app.ended();
    let kept = desk.desk.change_picks_unless_ended(Some(before), |picks| {
        desk.desk.asks_for_each_app_again();
        picks.allow_every_app(true);
    });
    assert_eq!(kept, Ok(()));
    assert!(!is_allowed(&desk));
    desk.desk.ends_every_app();
    assert_eq!(desk.present()["everyApp"]["isKept"], true);
}

/// The call that asked has long given up as the person answers, and every app is allowed by then.
#[test]
fn a_no_goes_before_the_yes_for_every_app_until_a_yes_to_that_very_app() {
    let desk = desk();
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
    sets(&desk, true);
    desk.answers("refuse").expect("it is refused");
    let lines = desk.hand.lines().len();
    assert_eq!(code(&desk.looks(&turn, "Mail")), "not_picked");
    // The next request asks, and other conversations go by the wider yes.
    let next = desk.turn(1);
    assert_eq!(code(&desk.looks(&next, "Mail")), "waiting_for_person");
    assert_eq!(desk.hand.lines().len(), lines);
    let other = desk.turn(2);
    assert_eq!(code(&desk.looks(&other, "Mail")), "looked");
    desk.ends(&other);
    desk.answers("this-conversation").expect("it is allowed");
    assert_eq!(code(&desk.looks(&next, "Mail")), "looked");
}

#[test]
fn a_no_goes_before_an_earlier_pick_and_a_later_pick_before_the_no() {
    let desk = desk();
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
    let picks = || desk.does("hand_pick", &json!({ "id": "com.apple.mail" }));
    picks().expect("it is picked");
    desk.answers("refuse").expect("it is refused");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "not_picked");
    picks().expect("it is picked");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
}

/// It goes by what let the turn in as it ended, since the agent may be gone by then.
#[test]
fn the_last_look_of_a_turn_outlives_neither_off_nor_a_no() {
    let id = |desk: &PlantedDesk| desk.desk.apps(Duration::from_secs(60))[1].copy.id.clone();
    let after = |then: &dyn Fn(&PlantedDesk, &Turn)| {
        let desk = desk();
        sets(&desk, true);
        let turn = desk.turn(1);
        desk.looks(&turn, "Mail");
        assert_eq!(code(&desk.presses(&turn, "Mail", "Send")), "changed");
        let (grant, ended) = {
            let mut board = desk.desk.board();
            let grant = board.talk(turn.of).grant_of(&id(&desk));
            (grant, board.every_app.ended())
        };
        then(&desk, &turn);
        let look = desk
            .desk
            .last_look(turn, &id(&desk), (grant.as_ref(), ended));
        look.is_some()
    };
    assert!(after(&|desk, turn| desk.desk.run_ended(&turn.of)));
    assert!(!after(&|desk, _| sets(desk, false)));
    assert!(!after(&|desk, turn| {
        let mut board = desk.desk.board();
        board.talk(turn.of).refuse(id(desk), Refused::App);
    }));
}

/// A disk that hangs is no failure to write.
#[test]
fn off_holds_before_its_line_is_written() {
    let desk = desk();
    sets(&desk, true);
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    let log = tempfile::tempdir().expect("a folder");
    let door = Door::with_log_in(log.path().to_path_buf(), Turns::shared_with_nobody());
    let acts = acts(&desk.desk, door);
    let offer = acts.offer(OFF, &json!({})).expect("it is offered");
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    let _slow = FaultRun::under(log.path(), 0, Fault::Meanwhile(Box::new(hangs)));
    thread::scope(|scope| {
        let answers = answers;
        let off = scope.spawn(|| acts.pressed(&offer));
        let at_most = Duration::from_secs(5);
        hanging.recv_timeout(at_most).expect("the log is asked");
        assert!(!is_allowed(&desk));
        assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
        answers.send(()).expect("the disk waits");
        off.join().expect("it ends").expect("it is off");
    });
    assert_eq!(desk.present()["everyApp"]["isKept"], true);
}

#[test]
fn a_pick_says_whether_it_counts_also_while_every_app_is_allowed() {
    let desk = desk();
    for id in [BLENDER, "com.example.own"] {
        desk.does("hand_pick", &json!({ "id": id }))
            .expect("it is picked");
    }
    let picks = desk.present()["picks"].clone();
    let picks = picks.as_array().expect("a list").iter();
    let needs: Vec<_> = picks
        .map(|pick| (pick["name"].clone(), pick["needsOwnYes"].clone()))
        .collect();
    let expected = [("Notes", false), ("Blender", true), ("Own", true)];
    assert_eq!(needs, expected.map(|(name, is)| (json!(name), json!(is))));
}
