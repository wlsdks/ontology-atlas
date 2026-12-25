use serde_json::json;

use super::played::{Played, answer_of, judged, still, terms};
use crate::actor::*;
use crate::conversation::tests::request;
use crate::conversation::{AskBecause, CallDoes, Remark};
use turn_judge::REMOVALS_WITHOUT_CARD;

#[test]
fn a_write_the_judge_allows_is_answered_once_the_door_brought_it() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.judges().await;
        assert!(app.answers_written().is_empty());
        assert_eq!(app.carries().await, AllowTaken::Sent);
        assert_eq!(app.answers_written(), ["answer 7 allow"]);
        assert!(matches!(app.remarks()[..], [Remark::AppliedUnasked { .. }]));
    });
}

#[test]
fn under_ask_before_every_write_there_is_only_a_card() {
    still(async {
        let mut app = Played::resting(Asking::EveryWrite).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.judges().await;
        assert!(app.allowed().is_none());
        assert_eq!(app.shown.cards.len(), 1);
        let taken = app.person_answers("allow", Rest::Asks).await;
        assert_eq!(taken, Answered::Taken);
        assert_eq!(app.answers_written(), ["answer 7 allow"]);
    });
}

#[test]
fn a_question_nobody_judged_or_nobody_brought_is_the_persons() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        drop(app.question());
        app.settle().await;
        assert_eq!(app.shown.cards.len(), 1);
        app.person_answers("reject", Rest::Asks).await;

        app.wants_to_write(8).await;
        app.judges().await;
        drop(app.allowed().expect("an allow"));
        app.settle().await;
        assert_eq!(app.shown.cards.len(), 1);
        assert_eq!(app.answers_written(), ["answer 7 reject"]);
    });
}

#[test]
fn questions_are_judged_one_after_another_each_with_what_the_last_one_did() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_remove(1).await;
        app.wants_to_remove(2).await;
        app.judges().await;
        assert!(app.question().is_none());
        app.carries().await;
        for id in 3..=u64::from(REMOVALS_WITHOUT_CARD) + 1 {
            app.wants_to_remove(id).await;
        }
        for _ in 1..REMOVALS_WITHOUT_CARD {
            app.judges().await;
            app.carries().await;
        }
        app.judges().await;
        assert!(app.allowed().is_none());
        let card = app.shown.cards.first().expect("a card");
        let removed: Vec<String> = (1..=6).map(|id| format!("concept-{id}")).collect();
        assert_eq!(card.because, AskBecause::Removals { concepts: removed });

        app.person_answers("allow", Rest::Allowed).await;
        app.wants_to_remove(9).await;
        app.judges().await;
        assert_eq!(app.carries().await, AllowTaken::Sent);
    });
}

#[test]
fn the_next_turn_counts_its_removals_from_none() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_remove(1).await;
        app.judges().await;
        app.carries().await;
        app.answers("session/prompt", json!({ "stopReason": "end_turn" }))
            .await;
        app.asks("Again.").await;
        app.wants_to_remove(2).await;
        let (judging, _) = app.question().expect("a question");
        let none = turn_judge::TurnRemovals::Counted { so_far: 0 };
        assert_eq!(judging.turn.removals, turn_judge::Known::Yes(none));
    });
}

#[test]
fn a_turn_the_program_opens_goes_by_the_terms_of_the_one_before_and_no_wider() {
    still(async {
        for asking in [Asking::ByTheRule, Asking::EveryWrite] {
            let mut app = Played::resting(Asking::ByTheRule).await;
            app.asks("Go.").await;
            app.answers("session/prompt", json!({ "stopReason": "end_turn" }))
                .await;
            app.handle.ask(asking);
            app.says(works()).await;
            app.wants_to_write(7).await;
            assert!(app.question().is_none(), "its undo is not taken");
            app.gives_undo(UndoTaken::Ready).await;
            app.judges().await;
            assert_eq!(app.allowed().is_some(), asking == Asking::ByTheRule);
        }
    });
}

#[test]
fn an_answer_that_comes_after_the_end_of_its_turn_changes_nothing() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.judges().await;
        let judged = app.allowed().expect("an allow");
        app.answers("session/prompt", json!({ "stopReason": "end_turn" }))
            .await;
        let next = app.handle.prompt(request("Again."), terms()).await;
        assert!(next.unwrap().answer.is_ok());
        let taken = answer_of(app.handle.allow(judged).await);
        app.settle().await;
        app.gives_undo(UndoTaken::Ready).await;
        if let Some((_, found)) = app.question() {
            drop(found);
            app.settle().await;
        }
        assert_ne!(taken, Ok(AllowTaken::Sent));
        assert!(!app.wrote("answer 7 allow"));
        assert!(app.shown.cards.is_empty());
    });
}

#[test]
fn a_proof_for_another_question_sends_nothing() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants_to_write(7).await;
        app.wants_to_write(8).await;
        let (first, found) = app.question().expect("a question");
        drop(found);
        app.settle().await;
        for _ in 0..2 {
            let (_, found) = app.question().expect("the second question");
            found.send(judged(&first)).unwrap();
            app.settle().await;
        }
        assert!(app.allowed().is_none());
        assert!(app.answers_written().is_empty());
        assert_eq!(app.shown.cards.len(), 2, "both are the person's");
    });
}

#[test]
fn a_question_nobody_can_read_is_the_persons_whatever_is_answered() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        app.wants(7, "Write", json!(["/vault/a.md"])).await;
        let (judging, found) = app.question().expect("a question");
        assert!(judging.put(|_| ()).is_none());
        drop(found);
        app.settle().await;
        let card = app.shown.cards.first().expect("a card");
        assert_eq!(card.subject.target, "Write");
        assert_eq!(card.does, CallDoes::Runs);
    });
}

#[test]
fn a_card_names_a_file_as_the_vault_does_and_a_write_of_atlas_by_its_tool_and_concept() {
    let named = [
        (
            "Write",
            json!({ "file_path": "/vault/wiki/a.md" }),
            "wiki/a.md",
            None,
        ),
        (
            "Write",
            json!({ "file_path": "/else/a.md" }),
            "/else/a.md",
            None,
        ),
        ("Write", json!({}), "Write", None),
        (
            "mcp__atlas__patch_concept",
            json!({ "slug": "capabilities/pay" }),
            "patch_concept",
            Some("capabilities/pay"),
        ),
        (
            "mcp__other__patch_concept",
            json!({ "slug": "capabilities/pay" }),
            "mcp__other__patch_concept",
            None,
        ),
    ];
    for (tool, input, target, concept) in named {
        still(async {
            let mut app = Played::resting(Asking::EveryWrite).await;
            app.asks("Go.").await;
            app.wants(7, tool, input).await;
            app.judges().await;
            let card = app.shown.cards.first().expect("a card");
            assert_eq!(card.subject.target, target);
            assert_eq!(card.subject.concept.as_deref(), concept);
            assert_eq!(card.does, CallDoes::Writes);
        });
    }
}

fn works() -> serde_json::Value {
    json!({
        "jsonrpc": "2.0",
        "method": "_claude/sdkMessage",
        "params": {
            "sessionId": crate::conversation::tests::SESSION,
            "message": {
                "type": "system", "subtype": "session_state_changed", "state": "running",
            },
        },
    })
}
