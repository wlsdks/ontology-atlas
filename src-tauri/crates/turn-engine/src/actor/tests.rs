//! A conversation as the app will hold it: a program played by hand at one end, the app at the other,
//! and the real judge between them.

mod judged;
mod lost_answers;
mod nobody_waits;
mod played;
mod taken_back;
mod undone;

use std::time::Duration;

use serde_json::json;

use super::*;
use crate::conversation::tests::{chunk, request};
use crate::conversation::{Change, EndBecause, Phase, Standing, Trouble, TurnOutcome};
use played::{Did, Played, still, terms, told_update};

#[test]
fn a_request_waits_for_its_undo_and_then_goes() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let sent = app.handle.prompt(request("Go."), terms()).await;
        let turn = sent.unwrap().answer.unwrap();
        app.settle().await;
        assert!(!app.wrote("session/prompt"));

        app.gives_undo(UndoTaken::Ready).await;
        assert!(app.wrote("session/prompt"));
        app.answers("session/prompt", json!({ "stopReason": "end_turn" }))
            .await;
        assert_eq!(app.ended, [(turn, TurnOutcome::Completed)]);
        assert_eq!(app.shown.phase, Phase::Ready);
    });
}

#[test]
fn a_request_whose_line_is_lost_fails_its_turn() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.loses_lines = true;
        app.asks("Go.").await;
        assert!(matches!(
            app.ended.as_slice(),
            [(_, TurnOutcome::Failed { .. })]
        ));
    });
}

#[test]
fn a_program_that_ends_by_itself_breaks_its_turn_after_its_last_words() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.updates(chunk("agent_message_chunk", "Last.")).await;
        let ended = FromProgram::Ended(crate::ProgramEnd::ByItself);
        app.lines.tell(ended).await.unwrap();
        app.settle().await;
        assert_eq!(
            app.shown.phase,
            Phase::Broken {
                trouble: Trouble::ProgramEnded
            }
        );
        assert_eq!(app.agent_words(), ["Last."]);
        assert_eq!(app.standing, Some(Standing::NoProgram));
    });
}

#[test]
fn an_end_told_while_no_more_lines_fit_waits_and_comes_after_them() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        for _ in 0..crate::limits::WAITING_LINES {
            let word = told_update(&chunk("agent_message_chunk", "x"));
            let line = agent_protocol::AgentLine::read(word.to_string());
            app.lines.tell(FromProgram::Said(line)).await.unwrap();
        }
        let ended = FromProgram::Ended(crate::ProgramEnd::ByItself);
        app.lines.tell(ended).await.unwrap();
        app.settle().await;
        let words = "x".repeat(crate::limits::WAITING_LINES);
        assert_eq!(
            app.agent_words(),
            [words.as_str()],
            "[R-EVT-1] the end of a program came before its lines: whoever tells it waits for room"
        );
        assert_eq!(app.standing, Some(Standing::NoProgram));
    });
}

#[test]
fn a_conversation_ends_once_nobody_reaches_it() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        let Played {
            handle,
            lines,
            ends,
            ..
        } = app;
        let last = handle.clone();
        drop(handle);
        last.ask(Asking::EveryWrite);
        drop(last);
        ends.await.unwrap();
        let late = FromProgram::IsFetched;
        assert_eq!(lines.tell(late).await, Err(Gone));
    });
}

#[test]
fn what_is_shown_is_told_in_one_unbroken_line() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        for number in 0..40 {
            let words = chunk("agent_message_chunk", &number.to_string());
            app.updates(words).await;
        }
        let whole: String = (0..40).map(|number| number.to_string()).collect();
        assert_eq!(app.agent_words(), [whole]);
        let is_known = |change: &Change| {
            matches!(
                change,
                Change::Phase {
                    phase: Phase::Working { .. }
                }
            )
        };
        assert!(app.changes.iter().any(is_known));
    });
}

#[test]
fn a_stopped_turn_that_does_not_end_has_its_program_ended_on_time() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        app.handle.stop(turn);
        app.settle().await;
        assert!(app.wrote("session/cancel"));
        assert!(app.ended_programs.is_empty());
        tokio::time::sleep(Duration::from_secs(5)).await;
        app.settle().await;
        assert_eq!(app.ended_programs, [EndBecause::StopUnanswered]);
        let is_lost = app.did.iter().any(|did| matches!(did, Did::Allow(_)));
        assert!(!is_lost);
    });
}
