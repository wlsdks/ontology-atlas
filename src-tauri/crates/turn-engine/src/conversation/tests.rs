//! The cases of the page's own tests, a program played by hand, and every recording.
#![expect(
    clippy::needless_pass_by_value,
    reason = "a line is written where it is heard"
)]

mod folding;
mod histories;
mod modes;
mod opening;
mod programs;
mod questions;
mod recordings;
mod script;
mod turns;
mod updates;

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use turn_judge::Asking;

use super::*;
use crate::protocol::client::Opening;
use agent_protocol::test_goldens::value;
use agent_protocol::{AtlasSaid, ClientInfo, OptionId};

pub(crate) const SESSION: &str = "session-1";

#[expect(clippy::disallowed_methods, reason = "tests count on from one moment")]
fn a_moment() -> Instant {
    Instant::now()
}

pub(crate) fn request(text: &str) -> Request {
    Request {
        text: text.to_string(),
        shown: None,
        author: Some(Author::Person),
    }
}

pub(crate) fn beginning(resume: Resume, asking: Asking) -> Beginning {
    Beginning {
        client_info: ClientInfo {
            name: "ontology-atlas".to_string(),
            title: "Ontology Atlas".to_string(),
            version: "0.0.0-test".to_string(),
        },
        opening: Opening {
            cwd: "/work/lamps".to_string(),
            mcp_servers: Vec::new(),
            instructions: None,
            meta: None,
        },
        resume,
        asking,
        modes_before: ModesBefore::Held,
        kept_model: None,
        work_mode: None,
        remembered: Vec::new(),
        remarks: Vec::new(),
    }
}

/// A recorded program, for a test beside this module.
pub(crate) fn a_program() -> Adapter {
    programs::claude()
}

/// A conversation, the program a test plays, and the first to follow what it shows.
pub(super) struct Chat {
    pub(super) conversation: Conversation,
    pub(super) now: Instant,
    pub(super) shown: View,
    /// Everything the conversation had others do and nobody took yet.
    pub(super) effects: Vec<Effect>,
    pub(super) published: Vec<Change>,
    /// The program's unanswered calls, by method.
    calls: HashMap<String, Vec<Value>>,
    /// Every line written, for a person to read.
    pub(super) wrote: Vec<String>,
    /// What the program would answer to an opening.
    pub(super) opens_as: Value,
}

impl Chat {
    pub(super) fn new(adapter: Adapter) -> Self {
        Self {
            conversation: Conversation::new(adapter),
            now: a_moment(),
            shown: View::default(),
            effects: Vec::new(),
            published: Vec::new(),
            calls: HashMap::new(),
            wrote: Vec::new(),
            opens_as: programs::claude_opens_in("default"),
        }
    }

    /// Takes the effects as the one who holds the conversation would, and follows along.
    pub(super) fn take(&mut self) {
        while let Some(effect) = self.conversation.next_effect() {
            match &effect {
                Effect::Publish(change) => {
                    self.shown.take(change);
                    self.published.push(change.clone());
                }
                Effect::Write(said) => self.wrote(said),
                _ => {}
            }
            self.effects.push(effect);
        }
        assert_eq!(&self.shown, self.conversation.view());
    }

    fn wrote(&mut self, said: &AtlasSaid) {
        let line = value(&said.line().expect("a line"));
        let method = line["method"].as_str().unwrap_or_default().to_string();
        let params = &line["params"];
        self.wrote.push(match method.as_str() {
            "" => format!(
                "answer {} {}",
                line["id"],
                line["result"]["outcome"]["optionId"]
                    .as_str()
                    .unwrap_or("cancelled")
            ),
            "session/set_mode" => {
                format!("{method} {}", params["modeId"].as_str().expect("a mode"))
            }
            _ => method.clone(),
        });
        if line.get("id").is_some() && !method.is_empty() {
            self.calls
                .entry(method)
                .or_default()
                .push(line["id"].clone());
        }
    }

    pub(super) fn hear_line(&mut self, line: &str) {
        let line = AgentLine::read(line.to_string());
        self.conversation.hear(line, self.now);
        self.take();
    }

    pub(super) fn hear(&mut self, line: Value) {
        self.hear_line(&line.to_string());
    }

    pub(super) fn call_of(&mut self, method: &str) -> Value {
        let open = self.calls.get_mut(method).filter(|calls| !calls.is_empty());
        let Some(calls) = open else {
            panic!("no open {method}: {:?}", self.wrote);
        };
        calls.remove(0)
    }

    /// Answers the oldest open call of a method.
    pub(super) fn answers(&mut self, method: &str, result: Value) {
        let id = self.call_of(method);
        self.hear(json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    }

    pub(super) fn refuses(&mut self, method: &str, message: &str) {
        let id = self.call_of(method);
        let error = json!({ "code": -32603, "message": message });
        self.hear(json!({ "jsonrpc": "2.0", "id": id, "error": error }));
    }

    pub(super) fn updates(&mut self, update: Value) {
        self.updates_in(SESSION, update);
    }

    pub(super) fn updates_in(&mut self, session: &str, update: Value) {
        self.hear(json!({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": { "sessionId": session, "update": update },
        }));
    }

    pub(super) fn says(&mut self, text: &str) {
        self.updates(chunk("agent_message_chunk", text));
    }

    /// The program tells its mode as one of its options.
    pub(super) fn moves_to(&mut self, mode: &str) {
        self.updates(json!({
            "sessionUpdate": "config_option_update",
            "configOptions": [{ "id": "mode", "category": "mode", "currentValue": mode }],
        }));
    }

    pub(super) fn takes_mode(&mut self, mode: &str) {
        self.moves_to(mode);
        self.answers("session/set_mode", Value::Null);
    }

    pub(super) fn begin(&mut self, beginning: Beginning) {
        self.conversation
            .open(beginning, self.now)
            .expect("no program runs");
        self.take();
        self.answers("initialize", json!({ "protocolVersion": 1 }));
    }

    /// Answers whatever an opening asks, in a program that takes everything.
    pub(super) fn opens(&mut self) {
        loop {
            let open = ["session/list", "session/load", "session/new"].into_iter();
            let mut open = open.filter(|method| self.has_open(method));
            if let Some(method) = open.next() {
                let result = if method == "session/list" {
                    json!({ "sessions": [] })
                } else {
                    self.opens_as.clone()
                };
                self.answers(method, result);
            } else if self.has_open("session/set_mode") {
                let mode = self.last_mode_asked();
                self.takes_mode(&mode);
            } else {
                break;
            }
        }
    }

    fn has_open(&self, method: &str) -> bool {
        self.calls
            .get(method)
            .is_some_and(|calls| !calls.is_empty())
    }

    fn last_mode_asked(&self) -> String {
        let mut modes = self.wrote.iter().rev();
        let mode = modes.find_map(|line| line.strip_prefix("session/set_mode "));
        mode.expect("a mode").to_string()
    }

    /// Sends a request to the agent at once.
    pub(super) fn asks(&mut self, text: &str) -> TurnId {
        let turn = self.conversation.prompt(request(text)).expect("it opens");
        self.conversation.turn_prepared(turn, self.now);
        self.take();
        turn
    }

    pub(super) fn ends_turn(&mut self, stop_reason: &str) {
        self.answers("session/prompt", json!({ "stopReason": stop_reason }));
    }

    pub(super) fn stops(&mut self) -> StopTaken {
        let taken = self.conversation.stop(self.now);
        self.take();
        taken
    }

    pub(super) fn waits(&mut self, time: Duration) {
        self.now += time;
        self.conversation.pass_time(self.now);
        self.take();
    }

    pub(super) fn ends(&mut self, how: ProgramEnd) {
        self.conversation.program_ended(how);
        self.calls.clear();
        self.take();
    }

    /// The program asks before a write of `file`; the question waits for the judge.
    pub(super) fn wants_to_write(&mut self, id: u64, file: &str) -> AskId {
        self.updates(json!({
            "sessionUpdate": "tool_call", "toolCallId": format!("call-{id}"), "title": "Write",
            "kind": "edit", "status": "pending", "rawInput": { "file_path": file },
        }));
        self.hear(json!({
            "jsonrpc": "2.0", "id": id, "method": "session/request_permission",
            "params": {
                "sessionId": SESSION,
                "toolCall": {
                    "toolCallId": format!("call-{id}"), "title": format!("Write {file}"),
                    "kind": "edit", "rawInput": { "file_path": file, "content": "lamp" },
                },
                "options": [
                    { "optionId": "always", "kind": "allow_always", "name": "Always" },
                    { "optionId": "allow", "kind": "allow_once", "name": "Allow" },
                    { "optionId": "reject", "kind": "reject_once", "name": "Reject" },
                ],
            },
        }));
        self.asked().expect("a question for the judge").id
    }

    /// The last question for the judge.
    pub(super) fn asked(&self) -> Option<&Asked> {
        self.effects.iter().rev().find_map(|effect| match effect {
            Effect::Judge(asked) => Some(asked),
            _ => None,
        })
    }

    pub(super) fn judges(&mut self, id: AskId, ruling: Ruling) -> Answered {
        let subject = Subject {
            target: "one.txt".to_string(),
            concept: None,
        };
        let answered = self.conversation.judged(
            id,
            Judged {
                subject,
                does: CallDoes::Writes,
                ruling,
            },
        );
        self.take();
        answered
    }

    pub(super) fn shows_card(&mut self, id: AskId) {
        let taken = self.judges(id, Ruling::AskPerson(AskBecause::Permission));
        assert_eq!(taken, Answered::Taken);
    }

    pub(super) fn answers_card(&mut self, id: AskId, option: &str) -> Answered {
        let answered = self.conversation.answer(id, Some(&OptionId::new(option)));
        self.take();
        answered
    }

    pub(super) fn view(&self) -> &View {
        &self.shown
    }

    pub(super) fn remarks(&self) -> Vec<&Remark> {
        let rows = self.view().rows.iter();
        let remarks = rows.filter_map(|row| match &row.body {
            RowBody::Remark { remark } => Some(remark),
            _ => None,
        });
        remarks.collect()
    }

    pub(super) fn calls_shown(&self) -> Vec<&CallRow> {
        let rows = self.view().rows.iter();
        let calls = rows.filter_map(|row| match &row.body {
            RowBody::Call { call } => Some(call.as_ref()),
            _ => None,
        });
        calls.collect()
    }

    /// The last turn's ending, as it was told to others.
    pub(super) fn turn_ended(&self) -> Option<&TurnOutcome> {
        self.effects.iter().rev().find_map(|effect| match effect {
            Effect::TurnEnded { outcome, .. } => Some(outcome),
            _ => None,
        })
    }

    pub(super) fn ended_programs(&self) -> Vec<EndBecause> {
        let effects = self.effects.iter();
        let ends = effects.filter_map(|effect| match effect {
            Effect::EndProgram(because) => Some(*because),
            _ => None,
        });
        ends.collect()
    }
}

pub(crate) fn chunk(kind: &str, text: &str) -> Value {
    json!({ "sessionUpdate": kind, "content": { "type": "text", "text": text } })
}

/// A conversation that rests in the program's asking mode.
pub(super) fn resting(asking: Asking) -> Chat {
    let mut chat = Chat::new(programs::claude());
    chat.begin(beginning(Resume::New, asking));
    chat.opens();
    assert_eq!(chat.view().phase, Phase::Ready);
    chat
}

pub(super) fn mode(id: &str) -> ModeId {
    ModeId::new(id)
}

pub(super) fn words(chat: &Chat) -> Vec<String> {
    let rows = chat.view().rows.iter();
    let words = rows.map(|row| match &row.body {
        RowBody::Person { request } => format!("person: {}", request.text),
        RowBody::Agent { text } => format!("agent: {text}"),
        RowBody::Thought { text } => format!("thought: {text}"),
        RowBody::Call { call } => format!("call: {} {:?}", call.title, call.state),
        RowBody::Remark { remark } => format!("remark: {remark:?}"),
    });
    words.collect()
}
