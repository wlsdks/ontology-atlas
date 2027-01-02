//! A task that Codex works on, as the app shows it: its questions, its end and what was said before. No Codex runs
//! here.

#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::time::Duration;

use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};
use terminal_host::Size;
use turn_engine::{LineBody, TalkStanding, TalkView};
use uuid::Uuid;

use super::operations::TaskEarlierTalk;
use super::talks::{OfTalk, Whose};
use super::tests::{Desk, offer, press, until};

const SESSION: &str = "0199a2f3-0000-7000-8000-000000000001";

fn report(event: &str, turn: &str, beside: &Value) -> Value {
    let mut report = json!({
        "hook_event_name": event, "session_id": SESSION, "turn_id": turn, "transcript_path": null,
        "cwd": "/work", "model": "gpt-5.6",
    });
    let fields = report.as_object_mut().unwrap();
    fields.extend(beside.as_object().unwrap().clone());
    report
}

/// As Codex tells it to a hook, and as it keeps it.
fn a_turn(turn: &str, message: &str, answer: &str) -> Vec<Value> {
    let keeps = |event: Value| json!({ "keeps": { "type": "event_msg", "payload": event } });
    let content = json!([{ "type": "text", "text": message, "text_elements": [] }]);
    vec![
        report("UserPromptSubmit", turn, &json!({ "prompt": message })),
        keeps(json!({ "type": "task_started", "turn_id": turn })),
        keeps(json!({
            "type": "item_completed", "turn_id": turn, "thread_id": SESSION,
            "item": { "type": "UserMessage", "id": format!("u{turn}"), "content": content },
        })),
        report("Stop", turn, &json!({ "last_assistant_message": answer })),
        keeps(json!({ "type": "task_complete", "turn_id": turn, "last_agent_message": answer })),
    ]
}

impl Desk {
    fn earlier_of(&self, task: Uuid) -> Option<String> {
        let input = serde_json::from_value(json!({ "task": task })).unwrap();
        let budget = Budget::of(Duration::from_secs(5));
        let told = Fetches::<TaskEarlierTalk>::fetch(&self.reads, input, &budget).unwrap();
        let told = serde_json::to_value(told).unwrap();
        serde_json::from_value(told["terminal"].clone()).unwrap()
    }

    fn view_of<T>(
        &self,
        task: Uuid,
        terminal: &str,
        read: impl FnOnce(&TalkView) -> T,
    ) -> Option<T> {
        let of = OfTalk::new(Whose::Task(task), terminal);
        self.reads.talks.of(&of, |talk| Some(read(talk.view())))
    }

    fn messages(&self, task: Uuid, terminal: &str) -> Vec<String> {
        let messages = |view: &TalkView| {
            let lines = view.lines.iter().filter_map(|line| match &line.body {
                LineBody::Person { text, .. } => Some(text.clone()),
                _ => None,
            });
            lines.collect()
        };
        self.view_of(task, terminal, messages).unwrap_or_default()
    }

    fn rests(&self, task: Uuid, terminal: &str) -> bool {
        let stands = self.view_of(task, terminal, |view| view.stands);
        stands == Some(TalkStanding::Answered)
    }

    /// Its agent ends, and nothing of this run is held of what it said.
    fn codex_ends(&self, task: Uuid) {
        let terminal = self.terminal();
        self.host.end(&terminal).unwrap();
        until("its end", || {
            self.view_of(task, &terminal, |view| view.stands) != Some(TalkStanding::Answered)
        });
        let home = self.home();
        for file in ["seen", "ready"] {
            fs::remove_file(home.join(file)).unwrap();
        }
    }
}

#[test]
fn what_was_said_in_a_task_on_codex_is_read_from_the_file_codex_keeps() {
    let (desk, task) = Desk::on_codex(&a_turn("t0", "one", "first"));
    let terminal = desk.terminal();
    until("its answer", || desk.rests(task, &terminal));
    desk.codex_ends(task);

    let read = desk.earlier_of(task).unwrap();
    assert_eq!(desk.messages(task, &read), ["one"]);
    assert_eq!(
        desk.earlier_of(task).as_ref(),
        Some(&read),
        "it is read once"
    );

    let mut reports = vec![report("SessionStart", "t1", &json!({ "source": "resume" }))];
    reports.extend(a_turn("t1", "two", "second"));
    desk.codex_tells(&reports);
    let size = Size { cols: 80, rows: 24 };
    desk.reads.work.continue_with(task, "two", size).unwrap();
    let next = desk.host.list().unwrap().pop().unwrap().id;
    until("both", || desk.messages(task, &next) == ["one", "two"]);
}

#[test]
fn a_question_of_codex_is_answered_where_the_task_is() {
    let asks = report(
        "PermissionRequest",
        "t0",
        &json!({ "tool_name": "Bash", "tool_input": { "command": "ls" } }),
    );
    let mut reports = a_turn("t0", "one", "first");
    reports.insert(1, asks);
    let (desk, task) = Desk::on_codex(&reports);
    until("its question", || desk.asks().len() == 1);
    let id = desk.id_of("ls");
    let acts = desk.acts();
    let offered = offer(&acts, &id, &json!({ "kind": "allow-once" })).unwrap();
    press(&acts, &offered);
    let answer = desk.home().join("answer-1");
    until("the answer", || answer.exists());
    let answer: Value = serde_json::from_slice(&fs::read(answer).unwrap()).unwrap();
    let decision = &answer["hookSpecificOutput"]["decision"]["behavior"];
    assert_eq!(decision, "allow");
    let terminal = desk.terminal();
    until("its end", || desk.rests(task, &terminal));
    assert!(desk.asks().is_empty());
}
