//! What a quit lets end and what it keeps from beginning.

use std::time::{Duration, Instant};

use act_door::Drained;
use serde_json::json;

use crate::{Atlas, RUNTIME, endings, not_done};

fn soon() -> Instant {
    Instant::now() + Duration::from_mins(1)
}

#[test]
fn a_quit_ends_the_change_in_hand_and_begins_no_other() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(4, "add-when-let-through");
    let unpressed = atlas.offer(1, "add");
    let running = atlas.press(&offer);
    atlas.world.until_arrived(1);
    atlas.door.close();
    assert_eq!(atlas.door.drain(Instant::now()), Drained::SomeStillRun);
    atlas.world.let_through(4);
    assert_eq!(atlas.door.drain(soon()), Drained::All);
    let told = RUNTIME.block_on(running).unwrap();
    let closing = "app-closing";
    assert_eq!(endings(told.clone()), ["done", closing, closing, closing]);
    let never = not_done(closing, "outside", &json!({ "kind": "never" }));
    assert_eq!(told.as_ref().unwrap()[1], never);
    assert_eq!((atlas.effects(), atlas.log().len()), (1, 2));
    assert_eq!(atlas.pressed(&unpressed), Err(closing));
    assert_eq!(atlas.pressed(&offer), told, "what was done is still told");
}

#[test]
fn a_quit_asked_while_a_target_is_read_again_changes_nothing() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "quit-in-the-look");
    let told = endings(atlas.pressed(&offer));
    assert_eq!(
        told,
        ["app-closing", "app-closing"],
        "[R-LIFE-7] answer starting or app-closing: do not hold the ask"
    );
    assert_eq!(atlas.effects(), 0);
    assert_eq!(atlas.log(), ["will", "app-closing"]);
    assert_eq!(atlas.door.drain(Instant::now()), Drained::All);
}
