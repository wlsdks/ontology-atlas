use std::time::Duration;

use act_door::Performs;
use atlas_contract::{Act, Budget, FailureCode, Fetch, Fetches, Halt};
use serde_json::{Value, json};

use super::hand_app_icon::HandAppIcon;
use super::hand_apps::HandApps;
use super::hand_ask_answer::HandAskAnswer;
use super::hand_go_on::HandGoOn;
use super::hand_is_offered::HandIsOffered;
use super::hand_pick::HandPick;
use super::hand_stop::HandStop;
use super::hand_unpick::HandUnpick;
use crate::Desk;

const CONVERSATION: &str = "00000000-0000-0000-0000-000000000000";

fn budget() -> Budget {
    Budget::of(Duration::from_secs(5))
}

fn fetched<F: Fetch>(input: Value) -> Value
where
    Desk: Fetches<F>,
{
    let input = serde_json::from_value(input).expect("the input reads");
    let Ok(answer) = Fetches::<F>::fetch(&Desk::default(), input, &budget()) else {
        panic!("{} refused", F::NAME);
    };
    serde_json::to_value(answer).expect("writes")
}

fn refused<A: Act>(input: Value) -> &'static str
where
    Desk: Performs<A>,
{
    let input = serde_json::from_value(input).expect("the input reads");
    match Performs::<A>::offer(&Desk::default(), input, &budget()) {
        Err(Halt::Refused(why)) => why.code(),
        Err(Halt::Late) => "late",
        Ok(_) => "offered",
    }
}

#[test]
fn a_build_without_the_hand_says_so() {
    assert_eq!(fetched::<HandIsOffered>(json!({})), json!(false));
}

#[test]
fn the_list_of_apps_is_empty_and_no_icon_is_told() {
    assert_eq!(
        fetched::<HandApps>(json!({ "find": "" })),
        json!({ "open": [], "others": [], "more": 0 })
    );
    assert_eq!(
        fetched::<HandAppIcon>(json!({ "id": "com.apple.notes" })),
        json!({ "png": null })
    );
}

#[test]
fn no_act_is_offered_while_there_is_nothing_to_change() {
    let app = json!({ "id": "com.apple.notes" });
    assert_eq!(refused::<HandPick>(app.clone()), "hand-app-not-found");
    assert_eq!(refused::<HandUnpick>(app), "hand-app-not-picked");
    for answer in ["refuse", "this-request", "this-conversation", "always"] {
        let input = json!({ "ask": "1", "answer": answer });
        assert_eq!(refused::<HandAskAnswer>(input), "hand-ask-not-waiting");
    }
    let talk = json!({ "conversation": CONVERSATION });
    assert_eq!(refused::<HandStop>(talk), "hand-not-at-work");
    let goes_on = json!({ "conversation": CONVERSATION, "whileInFront": false });
    assert_eq!(refused::<HandGoOn>(goes_on), "hand-not-at-work");
}
