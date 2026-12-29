//! What was said in a task before Atlas was closed, read again from the file of its program. No Claude Code runs here.

#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::io::Write as _;
use std::time::Duration;

use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};
use turn_engine::{Hears, LineBody, TalkStanding, TalkView};
use uuid::Uuid;

use super::operations::TaskEarlierTalk;
use super::talks::{OfTalk, Whose};
use super::tests::{Desk, TASK, until};

impl Desk {
    fn keeps(&self, said: &[(&str, &str)]) {
        let mut parent = Value::Null;
        let lines = said.iter().zip(10..).map(|((by, words), n)| {
            let content = match *by {
                "user" => json!(words),
                _ => json!([{ "type": "text", "text": words }]),
            };
            let line = json!({
                "type": by, "uuid": format!("u{n}"), "parentUuid": parent, "isSidechain": false,
                "timestamp": format!("2026-12-26T01:00:{n}.123Z"), "sessionId": TASK,
                "message": { "role": by, "content": content, "stop_reason": "end_turn" },
            });
            parent = json!(format!("u{n}"));
            format!("{line}\n")
        });
        let file = self.kept_talk();
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, lines.collect::<String>()).unwrap();
    }

    fn earlier(&self) -> Option<String> {
        let input = serde_json::from_value(json!({ "task": TASK })).unwrap();
        let budget = Budget::of(Duration::from_secs(5));
        let told = Fetches::<TaskEarlierTalk>::fetch(&self.reads, input, &budget).unwrap();
        let told = serde_json::to_value(told).unwrap();
        serde_json::from_value(told["terminal"].clone()).unwrap()
    }

    fn view<T>(&self, terminal: &str, read: impl FnOnce(&TalkView) -> T) -> Option<T> {
        let of = OfTalk::new(Whose::Task(Uuid::parse_str(TASK).unwrap()), terminal);
        self.reads.talks.of(&of, |talk| Some(read(talk.view())))
    }

    fn words(&self, terminal: &str) -> Vec<String> {
        let words = |view: &TalkView| {
            let lines = view.lines.iter().filter_map(|line| match &line.body {
                LineBody::Person { text, .. } | LineBody::Words { text, .. } => Some(text.clone()),
                _ => None,
            });
            lines.collect()
        };
        self.view(terminal, words).unwrap()
    }
}

const SAID: [(&str, &str); 4] = [
    ("user", "one"),
    ("assistant", "first"),
    ("user", "two"),
    ("assistant", "second"),
];
const WORDS: [&str; 4] = ["one", "first", "two", "second"];

fn goes_on(source: &str) -> Value {
    json!({ "hook_event_name": "SessionStart", "source": source })
}

#[test]
fn a_task_can_be_read_before_anything_goes_on_with_it() {
    let desk = Desk::resting_until_it_reports(&[]);
    assert_eq!(desk.earlier(), None, "its program keeps nothing of it");
    desk.keeps(&SAID);
    let read = desk.earlier().unwrap();
    assert_eq!(desk.words(&read), WORDS);
    desk.view(&read, |view| {
        assert_eq!(view.stands, TalkStanding::Ended);
        assert!(!view.has_unheard_past);
    });
    assert_eq!(desk.earlier().as_ref(), Some(&read), "it is read once");
    desk.keeps(&SAID[..2]);
    let again = desk.earlier().unwrap();
    assert_eq!(desk.words(&again), WORDS[..2]);
    assert!(desk.view(&read, |_| ()).is_none(), "one reading is held");
    assert!(desk.asks().is_empty());
}

#[test]
fn an_agent_that_goes_on_with_a_task_has_its_earlier_words_before_its_own() {
    let prompt = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "three" });
    let desk = Desk::resting_until_it_reports(&[goes_on("resume"), prompt]);
    desk.keeps(&SAID);
    desk.goes_on();
    let terminal = desk.terminal();
    until("its own words", || desk.words(&terminal).len() == 5);
    assert_eq!(desk.words(&terminal)[..4], WORDS);
    desk.view(&terminal, |view| {
        assert!(!view.has_unheard_past);
        assert_eq!((view.hears, view.stands), (Hears::Yes, TalkStanding::Works));
        assert_eq!(view.turns.len(), 3);
    });
}

#[test]
fn a_message_that_its_file_already_holds_is_told_once() {
    let prompt = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "three" });
    let desk = Desk::resting_until_it_reports(&[goes_on("resume"), prompt]);
    desk.keeps(&SAID);
    let written_since = json!({
        "type": "user", "uuid": "u99", "parentUuid": "u13", "isSidechain": false,
        "timestamp": "2099-01-01T00:00:00.000Z", "sessionId": TASK,
        "message": { "role": "user", "content": "three" },
    });
    let mut file = fs::OpenOptions::new()
        .append(true)
        .open(desk.kept_talk())
        .unwrap();
    writeln!(file, "{written_since}").unwrap();
    desk.goes_on();
    let terminal = desk.terminal();
    until("its own words", || desk.words(&terminal).len() >= 5);
    assert_eq!(desk.words(&terminal)[..4], WORDS);
    assert_eq!(desk.words(&terminal)[4..], ["three"]);
}

#[test]
fn a_task_whose_file_is_gone_says_that_there_was_more() {
    let desk = Desk::resting_until_it_reports(&[goes_on("resume")]);
    desk.goes_on();
    let terminal = desk.terminal();
    let has_more = || desk.view(&terminal, |view| view.has_unheard_past);
    until("the mark", || has_more() == Some(true));
    assert!(desk.words(&terminal).is_empty());
}

#[test]
fn a_new_conversation_of_a_task_takes_nothing_from_its_file() {
    let prompt = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "two" });
    let desk = Desk::resting_until_it_reports(&[goes_on("startup"), prompt]);
    desk.keeps(&SAID);
    desk.goes_on();
    let terminal = desk.terminal();
    until("its words", || !desk.words(&terminal).is_empty());
    assert_eq!(desk.words(&terminal), ["two"]);
}
