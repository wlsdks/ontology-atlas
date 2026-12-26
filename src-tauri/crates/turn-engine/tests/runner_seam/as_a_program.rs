//! A: the terminal's runner speaks the agent protocol. It answers Atlas as an agent program would, and
//! today's conversation is not changed by a line.

use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

use agent_programs::adapter_of;
use agent_protocol::{AgentLine, ClientInfo, OptionId};
use serde_json::{Value, json};
use turn_engine::*;

use super::script::Step;
use super::{Claims, Way};

const SESSION: &str = "session";

/// The seam itself: hooks in, lines of the protocol out, and lines of Atlas answered.
#[derive(Default)]
pub struct HooksAsAProgram {
    prompt: Option<Value>,
    held_end: Option<String>,
    said: String,
    parts: HashMap<String, (u64, HashMap<u64, String>)>,
    asks: Vec<(u64, Value)>,
    asked: u64,
    pub entered: Vec<String>,
    pub allowed: Vec<(u64, bool)>,
    works: bool,
}

impl HooksAsAProgram {
    fn update(update: Value) -> Value {
        json!({ "jsonrpc": "2.0", "method": "session/update", "params": { "sessionId": SESSION, "update": update } })
    }

    /// The one extension today's Claude adapter reads: the program says that it works by itself.
    fn state(&mut self, works: bool) -> Vec<Value> {
        if std::mem::replace(&mut self.works, works) == works {
            return Vec::new();
        }
        let state = if works { "running" } else { "idle" };
        vec![
            json!({ "jsonrpc": "2.0", "method": "_claude/sdkMessage", "params": { "sessionId": SESSION,
            "message": { "type": "system", "subtype": "session_state_changed", "state": state } } }),
        ]
    }

    fn answered(id: &Value, result: Value) -> Value {
        json!({ "jsonrpc": "2.0", "id": id, "result": result })
    }

    /// What Atlas wrote, and what the program would say to it.
    pub fn told(&mut self, line: &Value) -> Vec<Value> {
        let id = &line["id"];
        match line["method"].as_str() {
            Some("initialize") => vec![Self::answered(id, json!({ "protocolVersion": 1 }))],
            Some("session/new") => vec![Self::answered(
                id,
                json!({
                    "sessionId": SESSION,
                    "modes": { "currentModeId": "default", "availableModes": [{ "id": "default", "name": "default" }] },
                }),
            )],
            // Nobody can set it from here: it is said to be set.
            Some("session/set_mode") => vec![Self::answered(id, Value::Null)],
            Some("session/prompt") => {
                self.prompt = Some(id.clone());
                self.entered.push(
                    line["params"]["prompt"][0]["text"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string(),
                );
                Vec::new()
            }
            Some(_) => Vec::new(),
            None => {
                if let Some(at) = self.asks.iter().position(|(ask, _)| json!(ask) == *id) {
                    let (ask, _) = self.asks.remove(at);
                    let option = line["result"]["outcome"]["optionId"].as_str();
                    self.allowed.push((ask, option == Some("allow")));
                }
                Vec::new()
            }
        }
    }

    fn end(&mut self, reason: &str) -> Vec<Value> {
        self.held_end = None;
        let prompt = self.prompt.take();
        let mut out: Vec<Value> = prompt
            .map(|id| Self::answered(&id, json!({ "stopReason": reason })))
            .into_iter()
            .collect();
        out.extend(self.state(false));
        out
    }

    pub fn hook(&mut self, report: &Value) -> Vec<Value> {
        let text = |name: &str| report[name].as_str().unwrap_or_default().to_string();
        let mut out = Vec::new();
        match report["hook_event_name"].as_str().unwrap_or_default() {
            // Words of the person that Atlas did not send have no line in the protocol.
            "UserPromptSubmit" => out.extend(self.state(true)),
            "MessageDisplay" => {
                out.extend(
                    self.held_end
                        .is_none()
                        .then(|| self.state(true))
                        .unwrap_or_default(),
                );
                let (next, early) = self.parts.entry(text("message_id")).or_default();
                early.insert(report["index"].as_u64().unwrap_or(0), text("delta"));
                while let Some(delta) = early.remove(next) {
                    if *next == 0 {
                        self.said.clear()
                    }
                    *next += 1;
                    self.said.push_str(&delta);
                    out.push(Self::update(json!({ "sessionUpdate": "agent_message_chunk", "messageId": text("message_id"),
                        "content": { "type": "text", "text": delta } })));
                }
                if self.held_end.as_deref() == Some(self.said.as_str()) {
                    out.extend(self.end("end_turn"));
                }
            }
            "PreToolUse" => {
                out.extend(self.state(true));
                out.push(Self::update(json!({ "sessionUpdate": "tool_call", "toolCallId": text("tool_use_id"), "title": text("tool_name"),
                    "kind": "other", "status": "in_progress", "rawInput": report["tool_input"] })));
            }
            "PostToolUse" => out.push(Self::update(
                json!({ "sessionUpdate": "tool_call_update", "toolCallId": text("tool_use_id"),
                "status": "completed", "rawOutput": report["tool_response"] }),
            )),
            "PermissionRequest" => {
                self.asked += 1;
                self.asks.push((self.asked, report["tool_input"].clone()));
                out.push(json!({ "jsonrpc": "2.0", "id": self.asked, "method": "session/request_permission", "params": { "sessionId": SESSION,
                    "toolCall": { "toolCallId": format!("asked-{}", self.asked), "title": text("tool_name"), "kind": "other", "rawInput": report["tool_input"] },
                    // The protocol has no place for a reason, nor for a choice of several.
                    "options": [{ "optionId": "allow", "kind": "allow_once", "name": "Allow" }, { "optionId": "reject", "kind": "reject_once", "name": "Reject" }] } }));
            }
            "Stop" => {
                let last = text("last_assistant_message");
                if self.said == last {
                    out.extend(self.end("end_turn"))
                } else {
                    self.held_end = Some(last)
                }
            }
            "Interrupt" => out.extend(self.end("cancelled")),
            _ => {}
        }
        out
    }

    pub fn touched(&mut self) -> Vec<Value> {
        std::mem::take(&mut self.asks).into_iter()
            .map(|(id, _)| json!({ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": id } })).collect()
    }

    pub fn passes(&mut self) -> Vec<Value> {
        self.held_end
            .is_some()
            .then(|| self.end("end_turn"))
            .unwrap_or_default()
    }
}

pub struct AsAProgram {
    pub conversation: Conversation,
    pub program: HooksAsAProgram,
    pub view: View,
    pub now: Instant,
    pub refused: Vec<NotSent>,
    pub ends_the_program: usize,
    pub twice: bool,
}

impl AsAProgram {
    pub fn new(now: Instant) -> Self {
        let mut conversation = Conversation::new(adapter_of("claude-acp"));
        let named = |name: &str| name.to_string();
        let beginning = Beginning {
            client_info: ClientInfo {
                name: named("a"),
                title: named("A"),
                version: named("0"),
            },
            opening: Opening {
                cwd: named("/work/lamps"),
                mcp_servers: Vec::new(),
                instructions: None,
                meta: None,
            },
            resume: Resume::New,
            asking: Asking::EveryWrite,
            modes_before: ModesBefore::Held,
            kept_model: None,
            work_mode: None,
            remembered: Vec::new(),
            remarks: Vec::new(),
        };
        conversation.open(beginning, now).expect("no program runs");
        let mut way = Self {
            conversation,
            program: HooksAsAProgram::default(),
            view: View::default(),
            now,
            refused: Vec::new(),
            ends_the_program: 0,
            twice: false,
        };
        way.follow(VecDeque::new());
        way
    }

    pub fn follow(&mut self, mut lines: VecDeque<Value>) {
        loop {
            while let Some(effect) = self.conversation.next_effect() {
                match effect {
                    Effect::Publish(change) => self.view.take(&change),
                    Effect::Write(said) => {
                        let line =
                            serde_json::from_str(&said.line().expect("a line")).expect("JSON");
                        lines.extend(self.program.told(&line));
                    }
                    Effect::Judge(asked) => {
                        let subject = Subject {
                            target: String::new(),
                            concept: None,
                        };
                        let ruling = Ruling::AskPerson(AskBecause::Permission);
                        self.conversation.judged(
                            asked.id,
                            Judged {
                                subject,
                                does: CallDoes::Runs,
                                ruling,
                            },
                        );
                    }
                    Effect::EndProgram(_) => self.ends_the_program += 1,
                    _ => {}
                }
            }
            let Some(line) = lines.pop_front() else { break };
            self.conversation
                .hear(AgentLine::read(line.to_string()), self.now);
            if self.twice {
                self.conversation
                    .hear(AgentLine::read(line.to_string()), self.now);
            }
        }
    }
}

impl Way for AsAProgram {
    fn does(&mut self, step: &Step) {
        match step {
            Step::Hook(report) => {
                let lines = self.program.hook(report);
                self.follow(lines.into())
            }
            Step::Sends(text) => {
                let request = Request {
                    text: (*text).to_string(),
                    shown: None,
                    author: Some(Author::Person),
                };
                match self.conversation.prompt(request) {
                    Ok(turn) => self.conversation.turn_prepared(turn, self.now),
                    Err(why) => self.refused.push(why),
                }
                self.program.works |= self.program.prompt.is_some();
                self.follow(VecDeque::new());
            }
            Step::Allows => {
                let card = self.view.cards.first().map(|card| card.id);
                if let Some(card) = card {
                    self.conversation
                        .answer(card, Some(&OptionId::new("allow")));
                }
                self.follow(VecDeque::new());
            }
            Step::TouchesTheTerminal => {
                let lines = self.program.touched();
                self.follow(lines.into())
            }
            Step::Passes(seconds) => {
                let lines = self.program.passes();
                self.follow(lines.into());
                self.now += Duration::from_secs(*seconds);
                self.conversation.pass_time(self.now);
                self.follow(VecDeque::new());
            }
        }
    }

    fn rows(&self) -> Vec<String> {
        let rows = self.view.rows.iter();
        let rows = rows.map(|row| match &row.body {
            RowBody::Person { request } => format!("person: {}", request.text),
            RowBody::Agent { text } | RowBody::Thought { text } => format!("agent: {text}"),
            RowBody::Call { call } => format!("call: {} {:?}", call.title, call.state),
            RowBody::Remark { remark } => format!("remark: {remark:?}"),
        });
        rows.collect()
    }

    fn claims(&self) -> Claims {
        match (&self.view.phase, self.view.cards.is_empty()) {
            (Phase::AtRest | Phase::Broken { .. }, _) => Claims::Gone,
            (_, false) => Claims::Asks,
            (Phase::Starting, _) => Claims::NotKnown,
            (Phase::Ready | Phase::Failed { .. }, _) => Claims::Rests,
            (Phase::Working { .. }, _) => Claims::Works,
        }
    }
}
