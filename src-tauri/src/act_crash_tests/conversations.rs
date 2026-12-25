//! Each act of a conversation with something to change, for an Atlas that dies as it acts. What led up to
//! it went through a door of its own, so the log that is crashed holds the one act.

use std::path::Path;
use std::sync::Arc;

use act_door::{CatalogueBuilder, Door};
use serde_json::{Value, json};

use super::Scene;
use crate::acp::conversations::test_support::{App, Reach, asked_for};
use crate::acp::conversations::{DocumentCheck, operations};
use crate::transports::page::tests::MINT;

fn scene(door: Door, by: Reach, ready: impl FnOnce(&mut App) -> Value) -> Scene {
    let mut app = App::asked_by(
        || MINT.caller(),
        "crash",
        Arc::new(|_, _| DocumentCheck::NotOne),
    );
    let input = ready(&mut app);
    let flips = app.leaves_a_mark(by);
    let mut catalogue = CatalogueBuilder::with_door(door);
    operations::register(&mut catalogue, &app.conversations);
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(app),
    }
}

pub(super) fn start_scene(door: Door) -> Scene {
    scene(door, Reach::Start, |app| app.start_asked())
}

pub(super) fn prompt_scene(door: Door) -> Scene {
    scene(door, Reach::Line, |app| {
        asked_for(&app.opens(&app.start_asked()), "Go.")
    })
}

pub(super) fn choice_scene(door: Door) -> Scene {
    scene(door, Reach::Line, |app| {
        let talk = app.opens(&app.start_asked());
        json!({ "conversation": talk, "of": { "kind": "model", "model": "one" } })
    })
}

pub(super) fn answer_scene(door: Door) -> Scene {
    scene(door, Reach::Line, |app| {
        let talk = app.opens(&app.start_asked());
        app.asks(&talk, "Go.").unwrap();
        app.wants(7, "Write", Path::new("/elsewhere/a.md"));
        let card = app.card(&talk);
        json!({ "conversation": talk, "card": card, "option": "reject", "allowsLaterRemovals": false })
    })
}

pub(super) fn end_scene(door: Door) -> Scene {
    scene(
        door,
        Reach::End,
        |app| json!({ "conversation": app.opens(&app.start_asked()), "keeps": "nothing", "how": "asked" }),
    )
}
