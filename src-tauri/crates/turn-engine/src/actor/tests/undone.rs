//! What the undo store hears of a turn.

use serde_json::json;

use super::played::{Played, still};
use crate::actor::*;
use crate::conversation::{HolderRemark, Remark};

async fn call(app: &mut Played, id: &str, kind: &str, status: &str) {
    app.updates(json!({
        "sessionUpdate": "tool_call", "toolCallId": id, "title": id, "kind": kind,
        "status": status,
    }))
    .await;
}

async fn becomes(app: &mut Played, id: &str, status: &str) {
    app.updates(json!({
        "sessionUpdate": "tool_call_update", "toolCallId": id, "status": status,
    }))
    .await;
}

#[test]
fn calls_that_overlap_are_one_step_to_undo_and_reads_are_none() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        call(&mut app, "a", "edit", "pending").await;
        call(&mut app, "b", "read", "pending").await;
        becomes(&mut app, "a", "completed").await;
        becomes(&mut app, "b", "completed").await;
        call(&mut app, "c", "read", "completed").await;
        call(&mut app, "d", "execute", "completed").await;
        app.answers("session/prompt", json!({ "stopReason": "end_turn" }))
            .await;
        assert_eq!(
            app.undo_steps(),
            [
                "a began Write",
                "b began OnlyRead",
                "a ended Write",
                "b ended OnlyRead",
                "close",
                "c ended OnlyRead",
                "d ended Write",
                "close",
                "end",
            ]
        );
    });
}

#[test]
fn a_call_that_turns_out_to_write_is_told_again() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        app.asks("Go.").await;
        call(&mut app, "a", "read", "pending").await;
        app.updates(json!({
            "sessionUpdate": "tool_call_update", "toolCallId": "a", "kind": "edit",
        }))
        .await;
        becomes(&mut app, "a", "completed").await;
        let steps = app.undo_steps();
        assert_eq!(
            steps,
            [
                "a began OnlyRead",
                "a began Write",
                "a ended Write",
                "close",
            ]
        );
    });
}

#[test]
fn without_an_undo_the_request_goes_and_every_write_asks() {
    still(async {
        for lost in [false, true] {
            let mut app = Played::resting(Asking::ByTheRule).await;
            let sent = app
                .handle
                .prompt(crate::conversation::tests::request("Go."), super::terms());
            assert!(sent.await.unwrap().answer.is_ok());
            app.settle().await;
            if lost {
                app.did.clear();
                app.settle().await;
            } else {
                let reason = "too-many-files".to_string();
                app.gives_undo(UndoTaken::Unavailable { reason }).await;
            }
            assert!(app.wrote("session/prompt"));
            app.wants_to_write(7).await;
            app.judges().await;
            assert_eq!(app.shown.cards.len(), 1);
            let reason = if lost {
                "store-unavailable"
            } else {
                "too-many-files"
            };
            let said = Remark::Holder {
                says: HolderRemark::UndoUnavailable {
                    reason: reason.to_string(),
                },
            };
            assert_eq!(app.remarks(), [&said], "said once");
        }
    });
}

#[test]
fn a_write_that_would_go_with_an_undo_says_once_why_it_asks() {
    still(async {
        let mut app = Played::resting(Asking::ByTheRule).await;
        let sent = app
            .handle
            .prompt(crate::conversation::tests::request("Go."), super::terms());
        assert!(sent.await.unwrap().answer.is_ok());
        app.settle().await;
        app.gives_undo(UndoTaken::NotForThisTurn).await;
        for id in [7, 8] {
            app.wants_to_write(id).await;
            app.judges().await;
        }
        assert_eq!(app.shown.cards.len(), 2);
        assert_eq!(
            app.remarks(),
            [&Remark::Holder {
                says: HolderRemark::UndoNotReady
            }]
        );
    });
}
