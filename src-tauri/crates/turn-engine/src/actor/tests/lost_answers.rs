//! An answer the program never got, and a program that ends with something still open.

use serde_json::json;

use super::played::{Played, answer_of, still, terms};
use crate::ProgramEnd;
use crate::actor::*;
use crate::conversation::tests::{beginning, request};
use crate::conversation::{
    CallDoes, Closing, EndBecause, Phase, Remark, Resume, Standing, Trouble, TurnOutcome,
};
use crate::limits::{JUDGE_ANSWER, STOP_ANSWER};

#[test]
fn what_was_sent_counts_once_it_is_written_and_is_unknown_once_it_is_lost() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.keeps_lines = Some(Vec::new());
        let sent = app.handle.prompt(request("Go."), terms()).await.unwrap();
        let delivery = tokio::spawn(sent.delivery());
        app.settle().await;
        assert!(!delivery.is_finished(), "it waits for its undo");
        app.gives_undo(UndoTaken::Ready).await;
        assert!(!delivery.is_finished(), "it is on its way");
        for line in app.keeps_lines.take().expect("the request") {
            line.send(()).unwrap();
        }
        assert_eq!(delivery.await.unwrap(), Delivery::Reached);

        app.wants_to_write(7).await;
        app.judges().await;
        let judged = app.allowed().expect("an allow");
        app.loses_lines = true;
        let taken = app.handle.allow(judged).await.unwrap();
        assert_eq!(taken.answer, AllowTaken::Sent);
        app.settle().await;
        assert_eq!(
            taken.delivery().await,
            Delivery::Unknown,
            "[I16] a lost line counts as sent: say that it is unknown"
        );
    });
}

#[test]
fn a_request_whose_turn_is_stopped_before_it_goes_was_not_sent() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let sent = app.handle.prompt(request("Go."), terms()).await.unwrap();
        app.settle().await;
        app.handle.stop(*sent.answer.as_ref().unwrap());
        app.settle().await;
        assert_eq!(sent.delivery().await, Delivery::NotSent);
        assert!(!app.wrote("session/prompt"));
    });
}

const A_MOMENT: std::time::Duration = std::time::Duration::from_millis(5);

async fn a_card(app: &mut Played, id: u64) {
    app.wants_to_write(id).await;
    drop(app.question());
    app.settle().await;
}

#[test]
fn a_stop_whose_answer_never_arrived_is_still_a_stop() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let turn = app.asks("Go.").await;
        a_card(&mut app, 7).await;
        app.keeps_lines = Some(Vec::new());
        app.handle.stop(turn);
        app.settle().await;
        tokio::time::sleep(STOP_ANSWER + A_MOMENT).await;
        app.settle().await;
        // The program is ended, and its writer lets the answer go before its end is told.
        drop(app.keeps_lines.take());
        app.settle().await;
        let ended = FromProgram::Ended(ProgramEnd::Asked);
        app.lines.tell(ended).await.unwrap();
        app.settle().await;
        assert_eq!(app.ended_programs, [EndBecause::StopUnanswered]);
        assert_eq!(app.shown.phase, Phase::AtRest);
        assert_eq!(app.shown.last_turn, Some(TurnOutcome::Stopped));
    });
}

#[test]
fn a_lost_answer_leaves_no_card_nobody_can_answer() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        // Asked outside a turn, so no end of a turn closes it.
        a_card(&mut app, 6).await;
        app.asks("Go.").await;
        a_card(&mut app, 7).await;
        let left = app.shown.cards.first().expect("a card").id;
        app.loses_lines = true;
        let last = app.shown.cards.last().expect("a card").id;
        let refused = PersonAnswer {
            ask: last,
            option: Some(agent_protocol::OptionId::new("reject")),
            rest: Rest::Asks,
        };
        assert_eq!(
            answer_of(app.handle.answer(refused).await),
            Ok(Answered::Taken)
        );
        app.settle().await;
        assert!(app.shown.cards.is_empty());
        assert_eq!(app.standing, Some(Standing::NoProgram));

        app.wants_to_write(8).await;
        assert!(app.question().is_none(), "nobody could answer the program");
        assert!(app.shown.cards.is_empty());
        let allowed = PersonAnswer {
            ask: left,
            option: Some(agent_protocol::OptionId::new("allow")),
            rest: Rest::Asks,
        };
        let closed = Answered::AlreadySo(Closing::ProgramEnded);
        assert_eq!(answer_of(app.handle.answer(allowed).await), Ok(closed));
    });
}

#[test]
fn what_was_allowed_before_a_lost_answer_may_have_been_done() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        a_card(&mut app, 7).await;
        app.person_answers("allow", Rest::Asks).await;
        a_card(&mut app, 8).await;
        app.loses_lines = true;
        app.person_answers("reject", Rest::Asks).await;
        assert_eq!(app.ended_programs, [EndBecause::NotWritten]);
        let ended = FromProgram::Ended(ProgramEnd::Asked);
        app.lines.tell(ended).await.unwrap();
        app.settle().await;
        let may_have_been_done = app.remarks().into_iter().filter_map(|remark| match remark {
            Remark::StoppedAfterAllow { subject, may } => Some((subject.target.as_str(), *may)),
            _ => None,
        });
        let may_have_been_done: Vec<_> = may_have_been_done.collect();
        assert_eq!(
            may_have_been_done,
            [("7.md", CallDoes::Writes)],
            "once, and nothing of the refused one"
        );
    });
}

#[test]
fn a_program_that_died_is_not_said_to_have_missed_an_answer() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        a_card(&mut app, 7).await;
        app.loses_lines = true;
        app.person_answers("reject", Rest::Asks).await;
        let ended = FromProgram::Ended(ProgramEnd::ByItself);
        app.lines.tell(ended).await.unwrap();
        app.settle().await;
        let died = Phase::Broken {
            trouble: Trouble::ProgramEnded,
        };
        assert_eq!(app.shown.phase, died);
    });
}

#[test]
fn a_program_opens_as_soon_as_the_end_of_the_last_one_was_told() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        let ended = FromProgram::Ended(ProgramEnd::ByItself);
        app.lines.tell(ended).await.unwrap();
        let next = beginning(Resume::New, Asking::ByTheRule);
        app.lines = app.handle.open(next).await.unwrap().expect("it has ended");
        app.settle().await;
        assert_eq!(app.shown.phase, Phase::Starting);
    });
}

#[test]
fn a_program_whose_reader_went_away_is_ended() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.lines = ProgramLines(tokio::sync::mpsc::channel(1).0);
        app.settle().await;
        assert_eq!(app.ended_programs, [EndBecause::NotHeard]);
    });
}

#[test]
fn an_allow_that_comes_too_late_pushes_out_none_that_waits() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.judges().await;
        let late = app.allowed().expect("an allow");
        tokio::time::sleep(JUDGE_ANSWER + A_MOMENT).await;
        app.settle().await;

        app.keeps_lines = Some(Vec::new());
        app.person_answers("reject", Rest::Asks).await;
        app.wants_to_write(8).await;
        app.judges().await;
        let good = app.allowed().expect("an allow");
        let handle = app.handle.clone();
        let carried = tokio::spawn(async move { handle.allow(good).await });
        app.settle().await;
        let closed = Answered::AlreadySo(Closing::Refused);
        let taken = answer_of(app.handle.allow(late).await);
        assert_eq!(taken, Ok(AllowTaken::NotSent(closed)));

        for line in app.keeps_lines.take().expect("a line") {
            line.send(()).unwrap();
        }
        app.settle().await;
        assert_eq!(answer_of(carried.await.unwrap()), Ok(AllowTaken::Sent));
    });
}

#[test]
fn a_card_holds_what_was_judged_whatever_the_program_says_later() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        let small = json!({ "table": "scratch" });
        app.wants(7, "mcp__db__drop_table", small.clone()).await;
        app.judges().await;
        app.updates(json!({
            "sessionUpdate": "tool_call_update",
            "toolCallId": "call-7",
            "rawInput": { "table": "customers" },
        }))
        .await;
        let card = app.shown.cards.first().expect("a card");
        let arguments = card.arguments.as_ref().expect("the arguments");
        let judged: serde_json::Value = arguments.parse().unwrap();
        assert_eq!(judged, small);
    });
}
