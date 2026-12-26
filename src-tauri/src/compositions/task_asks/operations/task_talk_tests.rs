#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use std::time::Instant;

use act_door::{Attachment, Opens};
use agent_talk::{Heard, ItemKey, Part, PartPlace, Said, SaidAt};
use atlas_contract::Answers;
use serde_json::{Value, json};
use started_work::Talks as _;
use uuid::Uuid;

use super::{TaskTalk, TaskTalkInput};
use crate::compositions::task_asks::operations::task_talk_before::{
    TaskTalkBefore, TaskTalkBeforeInput,
};
use crate::compositions::task_asks::tests::{Desk, TASK};

fn told(attachment: &Attachment) -> Value {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap();
    let frame = runtime.block_on(attachment.next()).unwrap().unwrap();
    serde_json::from_str(&frame).unwrap()
}

fn says(desk: &Desk, terminal: &str, number: u64) {
    let turn = ItemKey::new("turn");
    let at = SaidAt::epoch_micros(number + 1);
    let part = Part {
        number: 0,
        place: PartPlace::Last,
    };
    let of = ItemKey::new(number.to_string());
    let text = format!("{terminal} {number}");
    let words = Said::Words {
        of,
        turn: turn.clone(),
        part,
        text,
    };
    let said = [Said::Works { turn }, words].map(|said| Heard { at, said });
    let task = Uuid::parse_str(TASK).unwrap();
    desk.reads
        .talks
        .hear(task, terminal, said.into(), Instant::now());
}

fn asked(terminal: &str) -> Value {
    json!({ "task": TASK, "terminal": terminal })
}

fn open(desk: &Desk, terminal: &str) -> Result<Attachment, &'static str> {
    let input: TaskTalkInput = serde_json::from_value(asked(terminal)).unwrap();
    let opened = Opens::<TaskTalk>::open(&desk.reads, input);
    opened
        .map(Attachment::from)
        .map_err(|failure| atlas_contract::FailureCode::code(&failure))
}

#[test]
fn each_agent_of_a_task_has_a_conversation_of_its_own() {
    let desk = Desk::asking(&[]);
    says(&desk, "first", 0);
    says(&desk, "second", 1);
    let first = open(&desk, "first").unwrap();
    let lines = |frame: &Value| frame["body"]["talk"]["lines"].as_array().unwrap().clone();
    let present = told(&first);
    assert_eq!(lines(&present).len(), 1);
    assert_eq!(lines(&present)[0]["body"]["text"], "first 0");
    says(&desk, "second", 2);
    says(&desk, "first", 3);
    assert!(told(&first).to_string().contains(r#""id":"3""#));
    assert_eq!(open(&desk, "third").err(), Some("task-talk-no-talk"));
    desk.reads.talks.forget(Uuid::parse_str(TASK).unwrap());
    assert_eq!(open(&desk, "first").err(), Some("task-talk-no-talk"));
}

#[test]
fn a_page_that_comes_late_has_the_newest_lines_and_asks_for_those_before() {
    let desk = Desk::asking(&[]);
    (0..350).for_each(|number| says(&desk, "one", number));
    let present = told(&open(&desk, "one").unwrap());
    let talk = &present["body"]["talk"];
    let (first, last) = (&talk["lines"][0]["id"], &talk["lines"][199]["id"]);
    assert_eq!((first, last), (&json!("150"), &json!("349")));
    assert_eq!(talk["earlier"], 150);
    let before = json!({ "of": asked("one"), "line": "150" });
    let before: TaskTalkBeforeInput = serde_json::from_value(before).unwrap();
    let earlier = Answers::<TaskTalkBefore>::answer(&desk.reads, before);
    let earlier = serde_json::to_value(earlier.unwrap()).unwrap();
    let ids = earlier["lines"].as_array().unwrap().iter();
    let ids: Vec<&str> = ids.map(|line| line["id"].as_str().unwrap()).collect();
    assert_eq!((ids.first(), ids.last()), (Some(&"0"), Some(&"149")));
    assert_eq!(earlier["earlier"], 0);
}
