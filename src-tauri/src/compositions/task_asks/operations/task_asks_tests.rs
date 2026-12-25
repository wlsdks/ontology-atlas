#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use act_door::{Attachment, Opens};
use serde_json::{Value, json};

use super::{TaskAsks, TaskAsksInput};
use crate::compositions::task_asks::tests::{Desk, TASK, offer, press};

/// What a page is told next.
fn told(attachment: &Attachment) -> Value {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap();
    let frame = runtime.block_on(attachment.next()).unwrap().unwrap();
    serde_json::from_str(&frame).unwrap()
}

#[test]
fn a_page_is_told_what_waits_now_and_each_change_after_it() {
    let desk = Desk::asking(&[
        ("Bash", json!({ "command": "one" })),
        (
            "Edit",
            json!({ "file_path": "/elsewhere", "old_string": "a", "new_string": "b" }),
        ),
    ]);
    let open = || {
        let attached = Opens::<TaskAsks>::open(&desk.reads, TaskAsksInput {});
        Attachment::from(attached.unwrap_or_else(|never| match never {}))
    };
    let page = open();
    let present = told(&page);
    let asks = present["body"]["asks"].as_array().unwrap();
    assert_eq!(
        (&present["kind"], asks.len()),
        (&json!("snapshot"), 2),
        "{present}"
    );
    assert!(
        asks.iter()
            .all(|ask| ask["task"] == TASK && ask["elsewhere"].is_null())
    );
    let id = desk.id_of("one");
    let acts = desk.acts();
    let offered = offer(&acts, &id, &json!({ "kind": "allow-once" })).unwrap();
    assert_eq!(press(&acts, &offered), "done");
    let went = told(&page);
    assert_eq!(went["body"], json!({ "kind": "went", "id": id }), "{went}");
    let anew = told(&open());
    assert_eq!(anew["body"]["asks"].as_array().unwrap().len(), 1, "{anew}");
}
