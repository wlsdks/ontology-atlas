//! The offer to go on with what Atlas cut off, put away.

use act_door::Door;
use serde_json::json;
use uuid::Uuid;

use crate::act_crash_tests::Scene;
use crate::compositions::ended_sessions::operations::ended_session_go_on::tests::Desk;

const LET_BE: &str = "cut_off_tasks_let_be";

pub(crate) fn let_be_scene(door: Door) -> Scene {
    let mut desk = Desk::new();
    let task = desk.cut_off();
    Scene {
        catalogue: desk.catalogue(door),
        input: json!({ "tasks": [task] }),
        flips: desk
            .root
            .join(format!("records/{}.json", desk.conversation)),
        keeps: Box::new(desk),
    }
}

#[test]
fn a_press_puts_the_offer_away_and_finds_none_the_next_time() {
    let mut desk = Desk::new();
    let task = desk.cut_off();
    let cut_off = |desk: &Desk| desk.work.list().unwrap()[0].cut_off.is_some();
    assert!(cut_off(&desk));
    let acts = desk.acts();
    let asked = json!({ "tasks": [task, Uuid::new_v4(), "no id"] });
    let ended = acts.pressed(&acts.offer(LET_BE, &asked).unwrap()).unwrap();
    assert_eq!(ended.as_array().unwrap().len(), 1, "{ended}");
    assert!(!cut_off(&desk));
    let again = acts.offer(LET_BE, &asked).unwrap_err().to_string();
    assert_eq!(again, "cut-off-tasks-let-be-not-cut-off");
}
