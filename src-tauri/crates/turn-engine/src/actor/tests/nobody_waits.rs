//! A host, a judge or a program that says nothing more holds up nobody for ever, and what one program left
//! undone is not the next one's.

use std::time::Duration;

use serde_json::json;

use super::played::{Did, Played, answer_of, still, terms};
use crate::actor::*;
use crate::conversation::tests::{beginning, request};
use crate::conversation::{CallDoes, Closing, EndBecause, Phase, Resume, Standing};
use crate::limits::{JUDGE_ANSWER, OPEN_QUESTIONS, UNDO_ANSWER};

const A_MOMENT: Duration = Duration::from_millis(5);

async fn later(app: &mut Played, time: Duration) {
    tokio::time::sleep(time + A_MOMENT).await;
    app.settle().await;
}

async fn ends_its_turn(app: &mut Played, reason: &str) {
    app.answers("session/prompt", json!({ "stopReason": reason }))
        .await;
}

#[test]
fn a_verdict_nobody_waits_for_holds_up_no_later_question() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.wants_to_write(8).await;
        let late = app.question().expect("a question");
        app.handle.stop(turn);
        app.settle().await;
        assert!(
            app.question().is_none(),
            "the second one closed with the stop"
        );
        ends_its_turn(&mut app, "cancelled").await;

        app.asks("Again.").await;
        app.wants_to_write(9).await;
        app.judges().await;
        assert_eq!(app.carries().await, AllowTaken::Sent);
        drop(late);
    });
}

#[test]
fn a_judge_or_a_door_that_says_nothing_leaves_the_question_to_the_person() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        let silent = app.question().expect("a question");
        later(&mut app, JUDGE_ANSWER).await;
        assert_eq!(app.shown.cards.len(), 1);
        drop(silent);

        app.wants_to_write(8).await;
        app.judges().await;
        let slow = app.allowed().expect("an allow");
        later(&mut app, JUDGE_ANSWER).await;
        assert_eq!(app.shown.cards.len(), 2);
        let taken = answer_of(app.handle.allow(slow).await);
        assert_eq!(taken, Ok(AllowTaken::NotSent(Answered::LeftToPerson)));
        assert!(app.answers_written().is_empty());
    });
}

#[test]
fn a_request_waits_for_its_undo_only_so_long_and_its_writes_ask() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let sent = app.handle.prompt(request("Go."), terms()).await;
        assert!(sent.unwrap().answer.is_ok());
        app.settle().await;
        later(&mut app, UNDO_ANSWER).await;
        assert!(app.wrote("session/prompt"));

        // Its late word changes nothing: what the turn did meanwhile is in no copy.
        app.gives_undo(UndoTaken::Ready).await;
        app.wants_to_write(7).await;
        app.judges().await;
        assert!(app.allowed().is_none());
        assert_eq!(app.shown.cards.len(), 1);
    });
}

#[test]
fn a_program_opens_before_the_end_of_the_last_one_was_told_and_hears_nothing_of_it() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        drop(app.question());
        app.settle().await;
        app.loses_lines = true;
        app.person_answers("reject", Rest::Asks).await;
        app.loses_lines = false;
        app.settle().await;
        assert_eq!(app.ended_programs, [EndBecause::NotWritten]);
        assert!(matches!(app.shown.phase, Phase::Broken { .. }));

        let next = beginning(Resume::New, Asking::ByTheRule);
        let lines = app.handle.open(next).await.unwrap().unwrap();
        let before = std::mem::replace(&mut app.lines, lines);
        app.settle().await;
        let ended = FromProgram::Ended(crate::ProgramEnd::ByItself);
        assert_eq!(before.tell(ended).await, Err(Gone));
        app.settle().await;
        assert_eq!(app.shown.phase, Phase::Starting);
        assert_eq!(app.standing, Some(Standing::Starting));
        app.opens().await;
        assert_eq!(app.shown.phase, Phase::Ready);
    });
}

#[test]
fn a_program_opens_once_at_a_time() {
    still(async {
        let app = Played::resting(Asking::ByTheRule).await;
        let next = beginning(Resume::New, Asking::ByTheRule);
        assert!(app.handle.open(next).await.unwrap().is_err());
    });
}

#[test]
fn a_program_nobody_listens_to_any_more_has_ended() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.lines = ProgramLines(tokio::sync::mpsc::channel(1).0);
        app.settle().await;
        assert!(matches!(app.shown.phase, Phase::Broken { .. }));
        assert_eq!(app.ended.len(), 1);
    });
}

#[test]
fn a_conversation_that_is_let_go_ends_what_it_began() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        app.let_go().await;
        assert_eq!(app.ended_programs, [EndBecause::LetGo]);
        let undo_ends = |did: &Did| matches!(did, Did::Undo(UndoStep::End { .. }));
        assert!(app.did.iter().any(undo_ends));
        assert_eq!(app.ended.first().map(|(ended, _)| *ended), Some(turn));
    });
}

#[test]
fn an_allow_waits_for_the_lines_before_it_and_can_be_taken_back_till_then() {
    for is_stopped in [false, true] {
        still(async {
            let mut app = Played::resting(Asking::ByTheRule).await;
            app.keeps_lines = Some(Vec::new());
            let turn = app.asks("Go.").await;
            app.wants_to_write(7).await;
            app.judges().await;
            let judged = app.allowed().expect("an allow");
            let handle = app.handle.clone();
            let carried = tokio::spawn(async move { handle.allow(judged).await });
            app.settle().await;
            assert!(
                app.answers_written().is_empty(),
                "the request is on its way"
            );

            if is_stopped {
                app.handle.stop(turn);
                app.settle().await;
                let closed = Answered::AlreadySo(Closing::Stopped);
                let taken = answer_of(carried.await.unwrap());
                assert_eq!(taken, Ok(AllowTaken::NotSent(closed)));
                assert_eq!(app.answers_written(), ["answer 7 cancelled"]);
            } else {
                for line in app.keeps_lines.take().expect("a line") {
                    line.send(()).unwrap();
                }
                app.settle().await;
                assert_eq!(answer_of(carried.await.unwrap()), Ok(AllowTaken::Sent));
                assert_eq!(app.answers_written(), ["answer 7 allow"]);
            }
        });
    }
}

#[test]
fn in_a_plan_a_write_is_the_persons_and_after_it_the_turn_goes_on_as_before() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.updates(json!({ "sessionUpdate": "current_mode_update", "currentModeId": "plan" }))
            .await;
        app.wants_to_write(7).await;
        app.judges().await;
        assert!(app.allowed().is_none());
        assert_eq!(app.shown.cards.len(), 1);
        app.person_answers("allow", Rest::Asks).await;

        let left = json!({ "sessionUpdate": "current_mode_update", "currentModeId": "default" });
        app.updates(left).await;
        app.wants_to_write(8).await;
        app.judges().await;
        assert_eq!(app.carries().await, AllowTaken::Sent);
    });
}

#[test]
fn a_question_of_another_conversation_goes_by_no_turn_of_this_one() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        let file = json!({ "file_path": "/vault/a.md" });
        app.wants_in("another", 7, "Write", file).await;
        let (judging, found) = app.question().expect("a question");
        assert!(judging.mandate.is_none());
        found.send(super::played::judged(&judging)).unwrap();
        app.settle().await;
        assert_eq!(app.shown.cards.len(), 1);

        let slug = json!({ "slug": "capabilities/pay" });
        app.wants_in("another", 8, "mcp__atlas__patch_concept", slug)
            .await;
        app.judges().await;
        assert_eq!(app.shown.cards.len(), 1);
        assert_eq!(app.answers_written(), ["answer 8 reject"]);
    });
}

#[test]
fn a_late_stop_of_an_earlier_turn_takes_back_no_stop_of_this_one() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let earlier = app.asks("Go.").await;
        ends_its_turn(&mut app, "end_turn").await;
        let turn = app.asks("Again.").await;
        app.handle.stop(turn);
        app.handle.stop(earlier);
        app.settle().await;
        assert!(app.wrote("session/cancel"));
    });
}

#[test]
fn a_stop_of_a_turn_there_never_was_hides_no_later_stop() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        app.handle.stop(TurnId::told(u32::MAX));
        app.settle().await;
        assert!(!app.wrote("session/cancel"));
        app.handle.stop(turn);
        app.settle().await;
        assert!(app.wrote("session/cancel"));
    });
}

#[test]
fn leaving_a_plan_is_shown_as_more_than_a_read() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_of_kind(
            "switch_mode",
            7,
            "ExitPlanMode",
            json!({ "plan": "Do it." }),
        )
        .await;
        drop(app.question());
        app.settle().await;
        let card = app.shown.cards.first().expect("a card");
        assert_eq!(card.does, CallDoes::Runs);
    });
}

#[test]
fn a_program_cannot_have_questions_without_end_open() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        for id in 1..=OPEN_QUESTIONS as u64 + 1 {
            app.wants_to_write(id).await;
        }
        let last = format!("answer {} reject", OPEN_QUESTIONS + 1);
        assert_eq!(app.answers_written(), [last]);
    });
}
