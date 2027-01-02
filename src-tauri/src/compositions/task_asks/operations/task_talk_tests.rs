#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use std::path::Path;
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
use crate::compositions::task_asks::tests::{Desk, TASK, until};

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
    let task = Uuid::parse_str(TASK).unwrap();
    let talks = &desk.reads.talks;
    talks.opened(task, "first", "claude", Path::new("/task"));
    talks.opened(task, "second", "claude", Path::new("/task"));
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
    talks.forgotten(task, "first");
    // What was on its way brings nothing back.
    says(&desk, "first", 4);
    assert_eq!(open(&desk, "first").err(), Some("task-talk-no-talk"));
    assert!(open(&desk, "second").is_ok());
    talks.left_the_list(task);
    assert_eq!(open(&desk, "second").err(), Some("task-talk-no-talk"));
}

#[test]
fn a_page_that_comes_late_has_the_newest_lines_and_asks_for_those_before() {
    let desk = Desk::asking(&[]);
    let task = Uuid::parse_str(TASK).unwrap();
    desk.reads
        .talks
        .opened(task, "one", "claude", Path::new("/task"));
    (0..350).for_each(|number| says(&desk, "one", number));
    let present = told(&open(&desk, "one").unwrap());
    let shown = &present["body"]["talk"];
    let (first, last) = (&shown["lines"][0]["id"], &shown["lines"][199]["id"]);
    assert_eq!((first, last), (&json!("150"), &json!("349")));
    assert_eq!(shown["earlier"], 150);
    let before = json!({ "of": asked("one"), "line": "150" });
    let before: TaskTalkBeforeInput = serde_json::from_value(before).unwrap();
    let earlier = Answers::<TaskTalkBefore>::answer(&desk.reads, before);
    let earlier = serde_json::to_value(earlier.unwrap()).unwrap();
    let ids = earlier["lines"].as_array().unwrap().iter();
    let ids: Vec<&str> = ids.map(|line| line["id"].as_str().unwrap()).collect();
    assert_eq!((ids.first(), ids.last()), (Some(&"0"), Some(&"149")));
    assert_eq!(earlier["earlier"], 0);
}

fn says_part(desk: &Desk, line: &str, number: u32, place: PartPlace, text: &str) {
    let turn = ItemKey::new("turn");
    let words = Said::Words {
        of: ItemKey::new(line),
        turn: turn.clone(),
        part: Part { number, place },
        text: text.to_owned(),
    };
    let at = SaidAt::epoch_micros(1);
    let said = [Said::Works { turn }, words].map(|said| Heard { at, said });
    let task = Uuid::parse_str(TASK).unwrap();
    let talks = &desk.reads.talks;
    talks.hear(task, "one", said.into(), Instant::now());
}

/// The values are made up.
#[test]
fn a_secret_in_an_answer_is_masked_as_it_is_shown() {
    let desk = Desk::asking(&[]);
    let task = Uuid::parse_str(TASK).unwrap();
    desk.reads
        .talks
        .opened(task, "one", "claude", Path::new("/task"));
    let open = || open(&desk, "one").unwrap();
    let words = || told(&open())["body"]["talk"]["lines"][0]["body"]["shown"].clone();
    let page = open();
    told(&page);
    let parts = [
        ("The file has:\n", Value::Null),
        ("TOKEN=abc123\n", json!("The file has:\nTOKEN=••••\n")),
        (
            "Nothing else.\n",
            json!("The file has:\nTOKEN=••••\nNothing else.\n"),
        ),
    ];
    for (number, (part, shown)) in (0..).zip(parts) {
        says_part(&desk, "answer", number, PartPlace::Within, part);
        assert_eq!(words(), shown);
    }
    says_part(&desk, "answer", 3, PartPlace::Last, "password: hunter2x");
    let whole = "The file has:\nTOKEN=••••\nNothing else.\npassword: ••••";
    assert_eq!(words(), whole);
    let heard = loop {
        let item = told(&page);
        let line = &item["body"]["change"]["line"]["body"];
        if line["shown"]
            .as_str()
            .is_some_and(|shown| shown.contains("password"))
        {
            break line.clone();
        }
    };
    assert_eq!(heard["shown"], whole);
    // The page reads some answers as data, so every letter is there too.
    assert!(heard["text"].as_str().unwrap().contains("TOKEN=abc123"));
}

#[test]
fn a_secret_in_an_earlier_answer_is_masked_as_it_is_shown() {
    let desk = Desk::asking(&[]);
    let task = Uuid::parse_str(TASK).unwrap();
    desk.reads
        .talks
        .opened(task, "one", "claude", Path::new("/task"));
    says_part(&desk, "answer", 0, PartPlace::Last, "TOKEN=abc123");
    (1..250).for_each(|number| says(&desk, "one", number));
    let before = json!({ "of": asked("one"), "line": "50" });
    let before: TaskTalkBeforeInput = serde_json::from_value(before).unwrap();
    let earlier = Answers::<TaskTalkBefore>::answer(&desk.reads, before);
    let earlier = serde_json::to_value(earlier.unwrap()).unwrap();
    assert_eq!(earlier["lines"][0]["body"]["shown"], "TOKEN=••••");
}

#[test]
fn what_the_agents_own_hooks_say_reaches_the_page() {
    let words = json!({
        "hook_event_name": "MessageDisplay", "turn_id": "t", "message_id": "m",
        "index": 0, "final": true, "delta": "세 개"
    });
    let stop = json!({
        "hook_event_name": "Stop", "last_assistant_message": "세 개", "background_tasks": []
    });
    let prompt = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "몇 개?" });
    let desk = Desk::reporting(&[prompt, words, stop]);
    let terminal = desk.terminal();
    let present = || told(&open(&desk, &terminal).unwrap())["body"]["talk"].clone();
    until("the answer", || present()["stands"] == "answered");
    let talk = present();
    let lines = talk["lines"].as_array().unwrap().iter();
    let texts: Vec<&str> = lines
        .map(|line| line["body"]["text"].as_str().unwrap())
        .collect();
    assert_eq!(texts, ["몇 개?", "세 개"]);
}

#[test]
fn a_conversation_goes_with_its_terminal() {
    let desk = Desk::reporting(&[]);
    let first = desk.terminal();
    (0..12).for_each(|_| desk.goes_on_in_another_terminal());
    assert!(desk.holds_terminal(&first), "twelve have ended");
    assert!(open(&desk, &first).is_ok());
    let second = desk.nth_terminal(1);
    desk.goes_on_in_another_terminal();
    assert!(!desk.holds_terminal(&first), "thirteen have ended");
    until("the first is let go", || open(&desk, &first).is_err());
    assert!(desk.holds_terminal(&second) && open(&desk, &second).is_ok());
}
