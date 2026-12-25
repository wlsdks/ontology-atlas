//! The client held to the recordings: what the page's client wrote and made of the same lines.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use super::*;
use agent_programs::{AskedFor, ModeHabits, ModeNews, Stated, adapter_of};
use agent_protocol::test_goldens::{Entry, GLUED, GOLDENS, PROGRAMS, entries, value};
use agent_protocol::{Chunk, Location, SlashCommand, ToolCall};

/// The modes of every script here, whatever program it plays.
pub(super) const HABITS: ModeHabits = ModeHabits {
    news: ModeNews::MaybeNone,
    asks: &["default", "plan", "read-only"],
    never_asks: &[],
};

/// The adapter of the program whose way of asking a recording holds.
fn adapter_in(name: &str) -> Adapter {
    let is_codex = name.starts_with("turn-")
        || ["codex", "correlated"]
            .iter()
            .any(|part| name.contains(part));
    Adapter {
        modes: HABITS,
        ..adapter_of(if is_codex { "codex-acp" } else { "claude-acp" })
    }
}

#[expect(clippy::disallowed_methods, reason = "tests count on from one moment")]
pub(super) fn a_moment() -> Instant {
    Instant::now()
}

/// Speaks for Atlas as a recording did, and hears what the recording's agent said.
struct Replay {
    name: &'static str,
    client: ProtocolClient,
    now: Instant,
    calls: HashMap<CallId, AtlasCall>,
}

impl Replay {
    fn of(name: &'static str) -> Self {
        Self {
            name,
            client: ProtocolClient::new(adapter_in(name)),
            now: a_moment(),
            calls: HashMap::new(),
        }
    }

    /// Makes the call `line` holds, and checks that the client writes the same line.
    fn says(&mut self, id: CallId, call: AtlasCall) {
        self.calls.insert(id, call.clone());
        // A recording may begin in the middle of a conversation.
        self.client.calls.skip_to(id);
        let expected = AtlasSaid::Calls {
            id,
            call: call.clone(),
        };
        let now = self.now;
        let client = &mut self.client;
        match call {
            AtlasCall::Initialize(Initialize { client_info, .. }) => {
                client.initialize(client_info, now)
            }
            AtlasCall::New(new) => {
                let instructed = instructions(new.system_prompt, new.meta);
                client.open(opening(new.cwd, new.mcp_servers, instructed), now)
            }
            AtlasCall::Load(load) => {
                let instructed = instructions(load.system_prompt, load.meta);
                let opening = opening(load.cwd, load.mcp_servers, instructed);
                client.reopen(load.session_id, opening, now)
            }
            AtlasCall::List(SessionList { cwd }) => client.list(cwd, now),
            AtlasCall::Prompt(Prompt { session_id, prompt }) => {
                client.prompt(session_id, prompt, now)
            }
            AtlasCall::SetModel(set) => client.set_model(set.session_id, set.model_id, now),
            AtlasCall::SetMode(set) => client.set_mode(set.session_id, set.mode_id, now),
            AtlasCall::SetConfigOption(set) => client.set_option(set, now),
        };
        assert_eq!(self.next(), Some(Step::Write(expected)), "{}", self.name);
    }

    fn next(&mut self) -> Option<Step> {
        self.client.next_step()
    }

    /// The next thing the client heard that the page made something of.
    fn next_reading(&mut self) -> Option<Value> {
        loop {
            match self.next()? {
                Step::Hear(heard) => {
                    if let Some(reading) = reading(&heard, &self.calls) {
                        return Some(reading);
                    }
                }
                Step::Write(said) => panic!("{}: an unexpected line {said:?}", self.name),
            }
        }
    }
}

type Instructed = (Option<String>, Option<Map<String, Value>>);

fn instructions(prompt: Option<SystemPrompt>, meta: Option<Map<String, Value>>) -> Instructed {
    if let Some(SystemPrompt::Append { content }) = prompt {
        let [PromptBlock::Text { text }] = content.as_slice() else {
            panic!("one text: {content:?}");
        };
        return (Some(text.clone()), meta);
    }
    let Some(mut members) = meta else {
        return (None, None);
    };
    let text = members.remove("systemPrompt").map(|prompt| {
        let text = prompt["append"].as_str().expect("instructions");
        text.to_string()
    });
    (text, Some(members).filter(|members| !members.is_empty()))
}

pub(super) fn opening(cwd: String, mcp_servers: Vec<McpServer>, instructed: Instructed) -> Opening {
    let (instructions, meta) = instructed;
    Opening {
        cwd,
        mcp_servers,
        instructions,
        meta,
    }
}

#[test]
fn the_client_writes_and_reads_in_each_golden_what_the_page_did() {
    for (name, golden) in GOLDENS {
        let mut replay = Replay::of(name);
        for entry in entries(golden) {
            match entry {
                Entry::FromAgent(line) => replay.client.hear(AgentLine::read(line)),
                Entry::Reading(page) => {
                    assert_eq!(replay.next_reading(), Some(as_heard(page)), "{name}");
                }
                Entry::FromAtlas(line) => match AtlasSaid::read(line).expect("a line of Atlas") {
                    AtlasSaid::Calls { id, call } => replay.says(id, call),
                    AtlasSaid::Cancels(SessionCancel { session_id }) => {
                        replay.client.cancel(session_id.clone());
                        let cancel = AtlasSaid::Cancels(SessionCancel { session_id });
                        assert_eq!(replay.next(), Some(Step::Write(cancel)), "{name}");
                    }
                    answer @ AtlasSaid::Answers { .. } => {
                        let written = replay.next().or_else(|| {
                            answer_as(&mut replay.client, &answer);
                            replay.next()
                        });
                        assert_eq!(written, Some(Step::Write(answer)), "{name}");
                    }
                },
            }
        }
        assert_eq!(replay.next_reading(), None, "{name}");
    }
}

fn answer_as(client: &mut ProtocolClient, answer: &AtlasSaid) {
    let AtlasSaid::Answers {
        id,
        answer: AtlasAnswer::Permission(outcome),
    } = answer
    else {
        panic!("only a question waits for the person: {answer:?}");
    };
    let chosen = match outcome {
        PermissionOutcome::Selected { option_id } => Some(option_id.clone()),
        PermissionOutcome::Cancelled => None,
    };
    client.answer(id, chosen);
}

/// The recordings of real programs were made by a runner that also did what the client never does,
/// such as an Allow after a cancel. So the calls are held to the line, and the answers to the rule.
#[test]
fn a_real_program_gets_one_answer_to_each_question_it_does_not_take_back() {
    let mut questions = 0;
    for (name, golden) in PROGRAMS {
        let mut replay = Replay::of(name);
        let mut open: HashSet<String> = HashSet::new();
        for entry in entries(golden) {
            match entry {
                Entry::FromAgent(line) => {
                    let line = AgentLine::read(line);
                    if let Ok(AgentSaid::Asks { id, .. }) = line.said() {
                        questions += 1;
                        assert!(open.insert(key(id)), "{name}");
                    }
                    replay.client.hear(line);
                }
                Entry::FromAtlas(line) if name == GLUED && AtlasSaid::read(line).is_err() => {}
                Entry::FromAtlas(line) => match AtlasSaid::read(line).expect("a line of Atlas") {
                    AtlasSaid::Calls { id, call } => replay.says(id, call),
                    AtlasSaid::Cancels(SessionCancel { session_id }) => {
                        replay.client.cancel(session_id);
                    }
                    answer @ AtlasSaid::Answers { .. } => {
                        answer_as(&mut replay.client, &answer);
                    }
                },
                Entry::Reading(_) => panic!("{name}: the page read none of these"),
            }
            while let Some(step) = replay.next() {
                match step {
                    Step::Write(AtlasSaid::Answers { id, .. }) => {
                        assert!(open.remove(&key(&id)), "{name}: a second answer to {id:?}");
                    }
                    Step::Hear(Heard::Settled(id)) => drop(open.remove(&key(&id))),
                    Step::Hear(Heard::Notice(notice)) => panic!("{name}: {notice:?}"),
                    Step::Write(_) | Step::Hear(_) => {}
                }
            }
        }
        let left: Vec<Step> = replay.client.close().collect();
        for step in left {
            if let Step::Hear(Heard::Settled(id)) = step {
                assert!(open.remove(&key(&id)), "{name}");
            }
        }
        assert!(open.is_empty(), "{name}: {open:?} got no end");
    }
    assert!(questions > 25, "{questions} questions");
}

fn key(id: &RequestId) -> String {
    serde_json::to_string(id).expect("an id")
}

fn reading(heard: &Heard, calls: &HashMap<CallId, AtlasCall>) -> Option<Value> {
    Some(match heard {
        Heard::Update { session_id, update } => {
            let mut reading = update_reading(update);
            let object = reading.as_object_mut().expect("an object");
            object.insert("sessionId".to_string(), json!(session_id));
            reading
        }
        Heard::Asked(question) => question_reading(question),
        Heard::RefusedUnstated => {
            json!({ "notice": "permission-context-missing:mcp-tool-approval" })
        }
        Heard::Answered { call, answer } => answer_reading(&calls[call], answer),
        Heard::Notice(Notice::NotJson) => json!({ "notice": "unparsable" }),
        Heard::Notice(Notice::Declined { method }) => {
            json!({ "notice": format!("declined:{method}") })
        }
        Heard::Notice(Notice::TooLong { .. })
        | Heard::Settled(_)
        | Heard::Told(_)
        | Heard::LineLost(_) => return None,
    })
}

fn question_reading(question: &Question) -> Value {
    let options = question.request.options.iter().flatten();
    let options: Vec<Value> = options
        .map(|option| {
            json!({ "optionId": option.option_id, "kind": option.kind, "name": option.name })
        })
        .collect();
    let asking = &question.asking;
    let stated: Option<&Stated> = match asking {
        AskedFor::Stated(stated) => Some(stated),
        AskedFor::Unreadable => None,
    };
    let tool = stated.and_then(|stated| stated.tool.as_ref());
    json!({
        "ask": value(&key(&question.id)),
        "sessionId": question.request.session_id,
        "title": question.request.title(),
        "toolCallId": question.call().and_then(|call| call.tool_call_id.as_ref()),
        "toolName": tool.map(|tool| &tool.name),
        "isVerified": tool.is_some_and(|tool| tool.named_in.is_verified()),
        "toolKind": stated.and_then(|stated| stated.kind.as_ref()),
        "statedPaths": stated.map_or(&[][..], |stated| &stated.listed),
        "rawInput": stated.map_or_else(|| json!({}), |stated| json!(stated.arguments)),
        "options": options,
    })
}

fn update_reading(update: &SessionUpdate) -> Value {
    let words = |kind: &str, chunk: &Chunk| {
        let content = chunk.content.as_ref();
        json!({ "update": kind, "text": content.and_then(|content| content.text.as_ref()) })
    };
    match update {
        SessionUpdate::UserMessageChunk(chunk) => words("user_message_chunk", chunk),
        SessionUpdate::AgentMessageChunk(chunk) => words("agent_message_chunk", chunk),
        SessionUpdate::AgentThoughtChunk(chunk) => words("agent_thought_chunk", chunk),
        SessionUpdate::ToolCall(call) => row_reading("tool_call", call, ["other", "pending"]),
        SessionUpdate::ToolCallUpdate(call) => row_reading("tool_call_update", call, ["", ""]),
        SessionUpdate::Plan(plan) => {
            let Some(entries) = plan.entries.as_deref() else {
                return json!({ "update": "plan", "plan": null });
            };
            let done = entries
                .iter()
                .filter(|entry| entry.status.as_deref() == Some("completed"));
            let (total, done) = (entries.len(), done.count());
            json!({ "update": "plan", "plan": { "total": total, "done": done, "replanned": false } })
        }
        SessionUpdate::UsageUpdate(usage) => {
            let context = usage.used.as_ref().zip(usage.size.as_ref());
            let context =
                context.map(|(used, size)| json!({ "usedTokens": used, "windowTokens": size }));
            json!({ "update": "usage_update", "context": context, "cost": usage.cost })
        }
        SessionUpdate::AvailableCommandsUpdate(told) => {
            let commands = told.available_commands.iter().flatten();
            let commands: Vec<Value> = commands
                .map(|SlashCommand { name, description }| {
                    json!({ "name": name, "description": description.as_deref().unwrap_or_default() })
                })
                .collect();
            json!({ "update": "available_commands_update", "commands": commands })
        }
        SessionUpdate::CurrentModeUpdate(moved) => {
            json!({ "update": "current_mode_update", "modeId": moved.current_mode_id })
        }
        SessionUpdate::ConfigOptionUpdate(_) => json!({ "update": "config_option_update" }),
        SessionUpdate::SessionInfoUpdate(_) => json!({ "update": "session_info_update" }),
        SessionUpdate::Unknown(update) => {
            let update: Value = update.parse().expect("an update");
            json!({ "update": update["sessionUpdate"] })
        }
    }
}

fn row_reading(update: &str, call: &ToolCall, [kind, status]: [&str; 2]) -> Value {
    let mut row = json!({
        "update": update,
        "toolCallId": call.tool_call_id,
        "title": call.title.as_deref().unwrap_or_default(),
        "toolKind": call.kind.as_ref().map_or_else(|| json!(kind), |kind| json!(kind)),
        "status": call.status.as_ref().map_or_else(|| json!(status), |status| json!(status)),
    });
    // The page titles the row of an MCP call with the tool's name, wherever the program puts it.
    let own = call
        .meta
        .as_ref()
        .and_then(|meta| meta.member("claudeCode")?.member("toolName")?.word());
    let own = own.as_deref();
    let name = own.or(call.name.as_deref());
    if let Some(name) = name.filter(|name| name.starts_with("mcp__")) {
        row["title"] = json!(name);
    }
    let locations: Vec<Value> = call
        .locations
        .iter()
        .flatten()
        .map(|Location { path, line }| json!({ "path": path, "line": line }))
        .collect();
    if !locations.is_empty() {
        row["locations"] = json!(locations);
    }
    for (name, member) in [
        ("rawInput", &call.raw_input),
        ("rawOutput", &call.raw_output),
    ] {
        if let Some(member) = member {
            row[name] = json!(member);
        }
    }
    row
}

fn answer_reading(call: &AtlasCall, answer: &Result<Reply, CallFailure>) -> Value {
    let name = match call {
        AtlasCall::Initialize(_) => "initialize",
        AtlasCall::New(_) => "session/new",
        AtlasCall::Load(_) => "session/load",
        AtlasCall::List(_) => "session/list",
        AtlasCall::Prompt(_) => "session/prompt",
        AtlasCall::SetModel(_) => "session/set_model",
        AtlasCall::SetMode(_) => "session/set_mode",
        AtlasCall::SetConfigOption(_) => "session/set_config_option",
    };
    let result = match answer {
        Ok(Reply::Ready(ready)) => {
            return json!({ "answer": name, "takesSystemPrompt": ready.takes_system_prompt() });
        }
        Ok(Reply::Opened(opened)) => opened_reading(opened),
        Ok(Reply::Listed(rows)) => {
            let rows = rows.iter().map(|row| {
                json!({
                    "sessionId": row.session_id, "cwd": row.cwd, "title": row.title,
                    "updatedAt": row.updated_at,
                })
            });
            Value::Array(rows.collect())
        }
        Ok(Reply::Ended(TurnEnded { stop_reason })) => json!({ "stopReason": stop_reason }),
        Ok(Reply::ModelSet | Reply::OptionSet(_)) => json!(true),
        Ok(Reply::ModeSet(moved)) => json!(*moved == ModeMove::Known),
        Err(CallFailure::Refused(_))
            if matches!(call, AtlasCall::SetModel(_) | AtlasCall::SetMode(_)) =>
        {
            json!(false)
        }
        Err(CallFailure::Refused(error)) => return json!({ "answer": name, "error": error }),
        Err(failure) => panic!("no recording holds {failure:?}"),
    };
    json!({ "answer": name, "result": result })
}

fn opened_reading(session: &OpenedSession) -> Value {
    let opened = &session.opened;
    let offered = opened.models.clone().unwrap_or_default();
    let modes = opened.modes.clone().unwrap_or_default();
    let model_rows = offered.available_models.iter().flatten();
    let model_rows = model_rows.map(|model| {
        json!({ "id": model.id(), "name": model.name, "description": model.description, "meta": null })
    });
    let of_modes = modes.available_modes.iter().flatten().map(|mode| {
        json!({
            "id": mode.id, "name": mode.name, "description": mode.description, "meta": mode.meta,
        })
    });
    json!({
        "sessionId": session.session_id,
        "models": model_rows.collect::<Vec<_>>(),
        "currentModelId": offered.current_model_id,
        "modes": of_modes.collect::<Vec<_>>(),
        "currentModeId": session.mode,
    })
}

/// A reading of the page without what it decided beyond the client: whether it asked, and which modes
/// it offers.
fn as_heard(mut reading: Value) -> Value {
    if let Some(asked) = reading
        .as_object_mut()
        .filter(|read| read.contains_key("reviewKind"))
    {
        asked.remove("reviewKind");
        let verified = asked.remove("writerCorrelation").is_some();
        asked.insert("isVerified".to_string(), json!(verified));
        if let Some(id) = asked.remove("allowed") {
            asked.insert("ask".to_string(), id);
        }
    }
    let Some(choices) = reading.pointer_mut("/result/choices").map(Value::take) else {
        return reading;
    };
    let plain = |rows: &Value| {
        let mut rows = rows.clone();
        for row in rows.as_array_mut().into_iter().flatten() {
            row.as_object_mut().map(|row| row.remove("metaKind"));
        }
        rows
    };
    json!({
        "answer": reading["answer"],
        "result": {
            "sessionId": reading["result"]["sessionId"],
            "models": plain(&choices["models"]),
            "currentModelId": choices["currentModelId"],
            "modes": plain(&choices["modes"]),
            "currentModeId": choices["currentModeId"],
        },
    })
}
