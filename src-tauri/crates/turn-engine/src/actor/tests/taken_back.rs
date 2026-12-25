//! What the person takes back reaches the conversation before anything that waits.

use super::played::{Played, still, told_update};
use crate::actor::*;
use crate::conversation::tests::chunk;
use crate::conversation::{Change, Phase, TurnStage};
use crate::limits::WAITING_LINES;
use agent_protocol::AgentLine;

#[test]
fn a_switch_to_asking_between_the_verdict_and_the_line_lets_nothing_through() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.judges().await;
        app.handle.ask(Asking::EveryWrite);
        assert_eq!(app.carries().await, AllowTaken::JudgedAgain);
        assert!(
            app.answers_written().is_empty(),
            "[R-TURN-13] an answer judged under a wider mandate was written: have it judged again"
        );

        app.judges().await;
        assert!(app.allowed().is_none());
        assert_eq!(app.shown.cards.len(), 1);
    });
}

#[test]
fn a_switch_while_the_judge_looks_has_it_look_again() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.handle.ask(Asking::EveryWrite);
        app.judges().await;
        assert!(app.allowed().is_none());
        app.judges().await;
        assert_eq!(app.shown.cards.len(), 1);
    });
}

#[test]
fn asking_switched_off_does_not_widen_the_open_turn() {
    still(async {
        let mut app = Played::resting(Asking::EveryWrite).await;
        app.asks("Go.").await;
        app.handle.ask(Asking::ByTheRule);
        app.wants_to_write(7).await;
        app.judges().await;
        assert!(
            app.allowed().is_none(),
            "[R-TURN-4] the mandate of an open turn grew: it may narrow, never widen"
        );
        assert_eq!(app.shown.cards.len(), 1);
    });
}

#[test]
fn a_stop_passes_everything_the_program_still_has_to_say() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        let words = told_update(&chunk("agent_message_chunk", "la")).to_string();
        for _ in 0..WAITING_LINES {
            let line = AgentLine::read(words.clone());
            app.lines.tell(FromProgram::Said(line)).await.unwrap();
        }
        app.changes.clear();
        app.handle.stop(turn);
        app.settle().await;
        assert!(app.wrote("session/cancel"));
        let [first, rest @ ..] = app.changes.as_slice() else {
            panic!("nothing changed")
        };
        let stage = TurnStage::Stopping;
        assert_eq!(
            *first,
            Change::Phase {
                phase: Phase::Working { turn, stage }
            }
        );
        assert!(
            rest.iter()
                .any(|change| matches!(change, Change::Row { .. }))
        );
    });
}

#[test]
fn a_stop_takes_back_an_allow_on_its_way_and_every_open_card() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.judges().await;
        app.handle.stop(turn);
        let taken = app.carries().await;
        assert!(matches!(taken, AllowTaken::NotSent(Answered::AlreadySo(_))));
        assert_eq!(app.answers_written(), ["answer 7 cancelled"]);
    });
}

#[test]
fn a_stop_of_a_turn_that_is_over_leaves_the_next_one_alone() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        app.answers(
            "session/prompt",
            serde_json::json!({ "stopReason": "end_turn" }),
        )
        .await;
        app.asks("Again.").await;
        app.handle.stop(turn);
        app.settle().await;
        assert!(!app.wrote("session/cancel"));
    });
}

#[test]
fn a_card_that_is_open_as_asking_is_switched_on_is_still_the_persons_to_allow() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        drop(app.question());
        app.settle().await;
        assert_eq!(app.shown.cards.len(), 1);
        app.handle.ask(Asking::EveryWrite);
        app.settle().await;
        app.person_answers("allow", Rest::Asks).await;
        assert_eq!(app.answers_written(), ["answer 7 allow"]);

        app.wants_to_write(8).await;
        app.judges().await;
        assert!(
            app.allowed().is_none(),
            "[R-TURN-11] the next write went by the wider mandate: narrow the open turn"
        );
    });
}
