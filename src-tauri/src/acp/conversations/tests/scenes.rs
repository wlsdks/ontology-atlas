//! Each act of a conversation with something to change, for an Atlas that dies as it acts. What led up to
//! it went through a door of its own, so the log that is crashed holds the one act.

use act_door::{CatalogueBuilder, Door};
use serde_json::{Value, json};

use super::{App, Mark, Path, Reach, asked_for, locked, operations};
use crate::act_crash_tests::Scene;

fn scene(door: Door, by: Reach, ready: impl FnOnce(&mut App) -> Value) -> Scene {
    let mut app = App::new("crash");
    let input = ready(&mut app);
    let file = app.data.path().join("reached");
    *locked(&app.programs.leaves) = Some(Mark {
        by,
        file: file.clone(),
    });
    let mut catalogue = CatalogueBuilder::with_door(door);
    operations::register(&mut catalogue, &app.conversations);
    Scene {
        catalogue,
        input,
        flips: file,
        keeps: Box::new(app),
    }
}

pub(crate) fn start_scene(door: Door) -> Scene {
    scene(door, Reach::Start, |app| app.start_asked())
}

pub(crate) fn prompt_scene(door: Door) -> Scene {
    scene(door, Reach::Line, |app| {
        asked_for(&app.opens(&app.start_asked()), "Go.")
    })
}

pub(crate) fn choice_scene(door: Door) -> Scene {
    scene(door, Reach::Line, |app| {
        let talk = app.opens(&app.start_asked());
        json!({ "conversation": talk, "of": { "kind": "model", "model": "one" } })
    })
}

pub(crate) fn answer_scene(door: Door) -> Scene {
    scene(door, Reach::Line, |app| {
        let talk = app.opens(&app.start_asked());
        app.asks(&talk, "Go.").unwrap();
        app.wants(7, "Write", Path::new("/elsewhere/a.md"));
        let card = app.card(&talk);
        json!({ "conversation": talk, "card": card, "option": "reject", "allowsLaterRemovals": false })
    })
}

pub(crate) fn end_scene(door: Door) -> Scene {
    scene(
        door,
        Reach::End,
        |app| json!({ "conversation": app.opens(&app.start_asked()), "keeps": "nothing", "how": "asked" }),
    )
}
