//! A message and a stop from Atlas, each report of them lost, late or doubled in turn.

use agent_talk::{Sending, WhyNotEntered};

use super::*;
use crate::limits::{SAID_BACK_WITHIN, STOPPED_WITHIN};

fn sending(of: &str, became: Sending) -> Said {
    let of = key(of);
    Said::Sending { of, became }
}

fn types(text: &str) -> Sending {
    Sending::Types { text: text.into() }
}

fn state(scene: &Scene) -> Option<SentState> {
    scene.talk.view().sending.as_ref().map(|sent| sent.state)
}

fn said_back() -> Sending {
    Sending::SaidBack { line: key("p") }
}

fn passes(scene: &mut Scene, time: std::time::Duration) {
    scene.talk.pass_time(scene.begins + time);
    scene.read_on();
}

const NOT_ENTERED: SentState = SentState::NotEntered {
    why: WhyNotEntered::NotThere,
};

fn not_entered() -> Sending {
    let why = WhyNotEntered::NotThere;
    Sending::NotEntered { why }
}

#[test]
fn a_message_is_not_confirmed_only_while_the_agent_has_not_said_it_back() {
    let mut scene = scene();
    scene.hear(sending("1", types("hello")));
    assert_eq!(state(&scene), Some(SentState::Typing));
    assert_eq!(scene.talk.waits_until(), None);
    scene.hear(sending("1", Sending::Entered));
    let until = scene.begins + SAID_BACK_WITHIN;
    assert_eq!(scene.talk.waits_until(), Some(until));
    passes(&mut scene, SAID_BACK_WITHIN / 2);
    assert_eq!(state(&scene), Some(SentState::Entered));
    passes(&mut scene, SAID_BACK_WITHIN);
    assert_eq!(state(&scene), Some(SentState::NotTold));
    assert_eq!(scene.talk.waits_until(), None);
    // Its report was late, and is believed.
    scene.hear(sending("1", said_back()));
    assert_eq!(state(&scene), Some(SentState::Sent));
    assert_eq!(scene.talk.view().sending.as_ref().unwrap().text, "");
}

#[test]
fn a_command_waits_for_no_word_of_the_agent_and_takes_one_that_comes() {
    let mut scene = scene();
    scene.hear(sending("1", types("/model")));
    scene.hear(sending("1", Sending::CommandEntered));
    assert_eq!(state(&scene), Some(SentState::CommandEntered));
    assert_eq!(scene.talk.waits_until(), None);
    passes(&mut scene, SAID_BACK_WITHIN);
    assert_eq!(state(&scene), Some(SentState::CommandEntered));
    scene.hear(sending("1", said_back()));
    assert_eq!(state(&scene), Some(SentState::Sent));
}

#[test]
fn a_message_that_was_said_back_stays_sent_whatever_comes_late() {
    let mut scene = scene();
    scene.hear(sending("1", types("hello")));
    scene.hear(sending("1", said_back()));
    for late in [Sending::Entered, not_entered(), Sending::LineIsClear] {
        scene.hear(sending("1", late));
        assert_eq!(state(&scene), Some(SentState::Sent));
    }
    passes(&mut scene, SAID_BACK_WITHIN);
    assert_eq!(state(&scene), Some(SentState::Sent));
}

#[test]
fn what_is_said_of_an_earlier_message_changes_nothing_of_the_newest() {
    let mut scene = scene();
    scene.hear(sending("1", types("one")));
    scene.hear(sending("1", Sending::Entered));
    scene.hear(sending("2", types("two")));
    assert_eq!(scene.talk.waits_until(), None);
    for of_the_first in [said_back(), not_entered(), Sending::LineIsClear] {
        scene.hear(sending("1", of_the_first));
        assert_eq!(state(&scene), Some(SentState::Typing));
    }
    assert_eq!(scene.talk.view().sending.as_ref().unwrap().text, "two");
}

#[test]
fn words_that_were_left_in_the_line_stand_in_the_view_until_the_line_is_clear() {
    let mut scene = scene();
    scene.hear(sending("1", types("hello")));
    scene.hear(sending("1", not_entered()));
    assert_eq!(state(&scene), Some(NOT_ENTERED));
    passes(&mut scene, SAID_BACK_WITHIN * 9);
    assert_eq!(state(&scene), Some(NOT_ENTERED));
    scene.hear(sending("1", Sending::LineIsClear));
    assert_eq!(state(&scene), None);
}

#[test]
fn an_agent_that_is_gone_says_nothing_back() {
    let mut scene = scene();
    scene.hear(sending("1", types("hello")));
    scene.hear(sending("1", Sending::Entered));
    scene.hear(Said::Gone);
    assert_eq!(state(&scene), Some(SentState::NotTold));
    assert_eq!(scene.talk.waits_until(), None);
}

fn ends_as(turn: &str, how: Ended) -> Said {
    Said::Rests {
        turn: key(turn),
        how,
        last: LastWords::NotTold,
        left_running: RunsOn::Nothing,
    }
}

#[test]
fn a_stop_waits_for_the_end_of_its_own_turn_and_of_no_other() {
    let ends: [&[fn() -> Said]; 4] = [
        &[|| ends_as("t", Ended::Stopped)],
        // It ended by itself just then.
        &[|| ends_as("t", Ended::Whole)],
        // Its end was lost, and the next one shows it.
        &[|| works("u")],
        &[|| Said::Gone],
    ];
    for end in ends {
        for is_late in [false, true] {
            let mut scene = scene();
            scene.hear(works("t"));
            scene.hear(Said::StopAsked);
            assert_eq!(scene.talk.view().stopping, Some(StopState::Asked));
            if is_late {
                passes(&mut scene, STOPPED_WITHIN);
                assert_eq!(scene.talk.view().stopping, Some(StopState::NotTold));
                assert_eq!(scene.talk.view().stands, TalkStanding::Works);
            }
            for said in end {
                scene.hear(said());
            }
            assert_eq!(scene.talk.view().stopping, None);
            assert_eq!(scene.talk.waits_until(), None);
        }
    }
}

#[test]
fn a_stop_of_no_turn_is_no_stop() {
    let mut scene = scene();
    scene.hear(Said::StopAsked);
    assert_eq!(scene.talk.view().stopping, None);
}
