//! The goldens of `tests/goldens/`: what the page's client said, heard and made of it.

use std::collections::{BTreeSet, HashMap};

use serde_json::value::RawValue;
use serde_json::{Map, Value, json};

use super::*;
use crate::limits::LONGEST_LINE_BYTES;

macro_rules! goldens {
    ($($name:literal),* $(,)?) => {
        [$(($name, include_str!(concat!("../../tests/goldens/", $name, ".trace")))),*]
    };
}

const GOLDENS: [(&str, &str); 11] = goldens![
    "agent-errors",
    "broken-lines",
    "claude-history",
    "codex-history",
    "permission-answers",
    "start",
    "turn-allowed",
    "turn-cancelled",
    "turn-refused",
    "unknown",
    "updates",
];

/// The members with a value that these types leave in the line, because nothing of the page reads
/// them, and the shapes the page drops too.
const LEFT_IN_THE_LINE: [&str; 12] = [
    "permission.options.{name}",
    "result.agentCapabilities.loadSession",
    "result.agentCapabilities.promptCapabilities",
    "result.agentCapabilities.sessionCapabilities.list",
    "result.agentInfo",
    "result.authMethods",
    "result.protocolVersion",
    "update.availableCommands.input",
    "update.content",
    "update.locations.line",
    "update.locations.{line}",
    "update.title",
];

enum Entry<'a> {
    FromAtlas(&'a str),
    FromAgent(String),
    Reading(Value),
}

fn entries(golden: &str) -> impl Iterator<Item = Entry<'_>> {
    golden.lines().map(|line| {
        let (who, said) = line.split_at(2);
        match who {
            "> " => Entry::FromAtlas(said),
            "< " => Entry::FromAgent(expanded(said)),
            "= " => Entry::Reading(value(said)),
            _ => panic!("a golden's line starts with `> `, `< ` or `= `: {line}"),
        }
    })
}

/// `{{x*3}}` is `xxx`.
fn expanded(line: &str) -> String {
    let Some((before, rest)) = line.split_once("{{") else {
        return line.to_string();
    };
    let Some((run, after)) = rest.split_once("}}") else {
        return line.to_string();
    };
    let (letter, count) = run.split_once('*').expect("a letter and a count");
    let count = count.parse().expect("a count");
    format!("{before}{}{after}", letter.repeat(count))
}

fn value(json: &str) -> Value {
    serde_json::from_str(&lenient::whole_characters(json)).expect("JSON")
}

fn agent_lines(golden: &str) -> Vec<AgentLine> {
    let lines = entries(golden).filter_map(|entry| match entry {
        Entry::FromAgent(line) => Some(AgentLine::read(line)),
        Entry::FromAtlas(_) | Entry::Reading(_) => None,
    });
    lines.collect()
}

#[test]
fn every_line_the_page_sent_is_a_line_these_types_write_with_the_same_meaning() {
    let mut lines = 0;
    for (name, golden) in GOLDENS {
        for entry in entries(golden) {
            let Entry::FromAtlas(line) = entry else {
                continue;
            };
            let said =
                AtlasSaid::read(line).unwrap_or_else(|error| panic!("{name}: {error}: {line}"));
            let written = said.line().expect("a line");
            assert_eq!(value(&written), value(line), "{name}");
            lines += 1;
        }
    }
    assert!(lines > 30, "{lines} lines");
}

#[test]
fn every_message_of_an_agent_means_the_same_when_it_is_written_back_and_read_again() {
    let mut messages = 0;
    for (name, golden) in GOLDENS {
        for line in agent_lines(golden) {
            let Ok(said) = line.said() else { continue };
            let again = AgentLine::read(said.line().expect("a line"));
            assert_eq!(again.said(), Ok(said), "{name}: {}", line.raw());
            messages += 1;
        }
    }
    assert!(messages > 60, "{messages} messages");
}

#[test]
fn a_member_these_types_leave_in_the_line_is_on_the_list() {
    let mut left = BTreeSet::new();
    for (_, golden) in GOLDENS {
        let mut calls = HashMap::new();
        for entry in entries(golden) {
            match entry {
                Entry::FromAtlas(line) => note_call(&mut calls, line),
                Entry::FromAgent(line) => {
                    let line = AgentLine::read(line);
                    if let Ok(said) = line.said() {
                        compare_with_the_line(said, line.raw(), &calls, &mut left);
                    }
                }
                Entry::Reading(_) => {}
            }
        }
    }
    assert_eq!(left, BTreeSet::from(LEFT_IN_THE_LINE.map(String::from)));
}

fn note_call(calls: &mut HashMap<CallId, AtlasCall>, line: &str) {
    if let Ok(AtlasSaid::Calls { id, call }) = AtlasSaid::read(line) {
        calls.insert(id, call);
    }
}

fn compare_with_the_line(
    said: &AgentSaid,
    raw: &str,
    calls: &HashMap<CallId, AtlasCall>,
    left: &mut BTreeSet<String>,
) {
    let line = value(raw);
    match said {
        AgentSaid::Asks { .. } => {
            let written = value(&said.line().expect("a line"));
            left_out("permission", &line["params"], &written["params"], left);
        }
        AgentSaid::Tells(AgentNews::Update { .. }) => {
            let written = value(&said.line().expect("a line"));
            let of = |line: &Value| line["params"]["update"].clone();
            left_out("update", &of(&line), &of(&written), left);
        }
        AgentSaid::Tells(AgentNews::Unknown(_)) => {}
        AgentSaid::Answers { id, answer } => {
            let Some(call) = id.call().and_then(|id| calls.get(&id)) else {
                return;
            };
            if let Ok(typed) = typed_result(call, answer) {
                left_out("result", &line["result"], &typed, left);
            }
        }
    }
}

fn typed_result<'a>(call: &AtlasCall, answer: &'a Answer) -> Result<Value, &'a RpcError> {
    let typed = match call {
        AtlasCall::Initialize(_) => json!(answer.result::<Initialized>()?),
        AtlasCall::New(_) | AtlasCall::Load(_) => json!(answer.result::<Opened>()?),
        AtlasCall::List(_) => json!(answer.result::<SessionRows>()?),
        AtlasCall::Prompt(_) => json!(answer.result::<TurnEnded>()?),
        AtlasCall::SetModel(_) | AtlasCall::SetMode(_) => json!({}),
    };
    Ok(typed)
}

/// The members of `line` that `written` lacks or says otherwise; `null` says nothing. A row that is gone is named by its
/// members in braces.
fn left_out(at: &str, line: &Value, written: &Value, left: &mut BTreeSet<String>) {
    match (line, written) {
        (Value::Object(line), Value::Object(written)) => {
            for (name, member) in line {
                let at = format!("{at}.{name}");
                match written.get(name) {
                    Some(same) => left_out(&at, member, same, left),
                    None if member.is_null() => {}
                    None => drop(left.insert(at)),
                }
            }
        }
        (Value::Array(line), Value::Array(written)) => {
            let mut kept = written.iter().peekable();
            for row in line {
                let mut lost = BTreeSet::new();
                match kept.peek() {
                    Some(next) if same_row(row, next) => {
                        left_out(at, row, next, &mut lost);
                        kept.next();
                    }
                    _ => {
                        let names: Vec<&str> = row
                            .as_object()
                            .into_iter()
                            .flat_map(Map::keys)
                            .map(String::as_str)
                            .collect();
                        lost.insert(format!("{at}.{{{}}}", names.join(",")));
                    }
                }
                left.append(&mut lost);
            }
        }
        _ if line == written || line.is_null() => {}
        _ => drop(left.insert(at.to_string())),
    }
}

/// Whether `written` is what is left of `row`: it says nothing the row does not.
fn same_row(row: &Value, written: &Value) -> bool {
    match (row, written) {
        (Value::Object(row), Value::Object(written)) => written
            .iter()
            .all(|(name, member)| row.get(name).is_some_and(|own| same_row(own, member))),
        (Value::Array(_), Value::Array(_)) => true,
        _ => row == written,
    }
}

/// The page's readings in order, against what the types say of the same lines.
#[test]
fn the_types_read_in_each_golden_what_the_page_read() {
    for (name, golden) in GOLDENS {
        let mut calls = HashMap::new();
        let mut read = Vec::new();
        let mut page = Vec::new();
        for entry in entries(golden) {
            match entry {
                Entry::FromAtlas(line) => note_call(&mut calls, line),
                Entry::FromAgent(line) => read.extend(reading(&AgentLine::read(line), &calls)),
                Entry::Reading(reading) => page.push(as_the_wire_says(reading)),
            }
        }
        assert_eq!(read, page, "{name}");
    }
}

fn reading(line: &AgentLine, calls: &HashMap<CallId, AtlasCall>) -> Option<Value> {
    match line.said() {
        Err(Unread::NotJson) => Some(json!({ "notice": "unparsable" })),
        Err(Unread::Blank | Unread::NotAMessage | Unread::TooLong { .. })
        | Ok(AgentSaid::Tells(AgentNews::Unknown(_))) => None,
        Ok(AgentSaid::Asks { id, ask }) => Some(match ask {
            AgentAsk::Permission(request) => ask_reading(id, request),
            AgentAsk::Unknown(Unknown { method, .. }) => {
                json!({ "notice": format!("declined:{method}") })
            }
        }),
        Ok(AgentSaid::Tells(AgentNews::Update { session_id, update })) => {
            let mut reading = update_reading(update);
            let object = reading.as_object_mut().expect("an object");
            object.insert("sessionId".to_string(), json!(session_id));
            Some(reading)
        }
        Ok(AgentSaid::Answers { id, answer }) => answer_reading(calls.get(&id.call()?)?, answer),
    }
}

fn ask_reading(id: &RequestId, request: &PermissionRequest) -> Value {
    let call = request.tool_call.clone().unwrap_or_default();
    let words = call
        .content
        .iter()
        .flatten()
        .find_map(|content| match content {
            ToolContent::Content(Said { content }) => content.as_ref()?.text.clone(),
            ToolContent::Diff(_) | ToolContent::Terminal(_) | ToolContent::Unknown(_) => None,
        });
    let stated = call.locations.iter().flatten();
    let stated: Vec<&str> = stated.map(|location| location.path.as_str()).collect();
    let options = request.options.iter().flatten();
    let options: Vec<Value> = options
        .map(|option| {
            json!({ "optionId": option.option_id, "kind": option.kind, "name": option.name })
        })
        .collect();
    json!({
        "ask": id,
        "sessionId": request.session_id,
        "title": call.title.or(words),
        "toolCallId": call.tool_call_id,
        "toolKind": call.kind,
        "statedPaths": stated,
        "rawInput": call.raw_input.map_or_else(|| json!({}), |input| json!(input)),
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
            let entries = plan.entries.as_deref().expect("entries");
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
    let meta = call.meta.as_ref();
    let meta: Value = meta.map_or(Value::Null, |meta| meta.parse().expect("JSON"));
    let own = meta["claudeCode"]["toolName"].as_str();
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

fn answer_reading(call: &AtlasCall, answer: &Answer) -> Option<Value> {
    let accepted = matches!(answer, Answer::Result(_));
    let (name, read) = match call {
        AtlasCall::Initialize(_) => {
            let takes = answer.result::<Initialized>().ok()?.takes_system_prompt();
            return Some(json!({ "answer": "initialize", "takesSystemPrompt": takes }));
        }
        AtlasCall::SetModel(_) => ("session/set_model", Ok(json!(accepted))),
        AtlasCall::SetMode(_) => ("session/set_mode", Ok(json!(accepted))),
        AtlasCall::New(_) => (
            "session/new",
            answer.result().map(|opened| opened_reading(&opened)),
        ),
        AtlasCall::Load(_) => (
            "session/load",
            answer.result().map(|opened| opened_reading(&opened)),
        ),
        AtlasCall::List(_) => {
            let rows = answer.result().map(|SessionRows { sessions }| {
                let rows = sessions.iter().flatten().map(|row| {
                    json!({
                        "sessionId": row.session_id, "cwd": row.cwd, "title": row.title,
                        "updatedAt": row.updated_at,
                    })
                });
                Value::Array(rows.collect())
            });
            let none_offered =
                matches!(&rows, Err(error) if error.code() == Some(RpcError::METHOD_NOT_FOUND));
            (
                "session/list",
                if none_offered { Ok(json!([])) } else { rows },
            )
        }
        AtlasCall::Prompt(_) => (
            "session/prompt",
            answer
                .result()
                .map(|TurnEnded { stop_reason }| json!({ "stopReason": stop_reason })),
        ),
    };
    Some(match read {
        Ok(result) => json!({ "answer": name, "result": result }),
        Err(error) => json!({ "answer": name, "error": error }),
    })
}

fn opened_reading(opened: &Opened) -> Value {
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
        "sessionId": opened.session_id,
        "models": model_rows.collect::<Vec<_>>(),
        "currentModelId": offered.current_model_id,
        "modes": of_modes.collect::<Vec<_>>(),
        "currentModeId": modes.current_mode_id,
    })
}

/// A reading of the page without what it decided beyond the line: which modes are safe, and the id
/// it asked for where an agent names none.
fn as_the_wire_says(mut reading: Value) -> Value {
    let Some(choices) = reading.pointer_mut("/result/choices").map(Value::take) else {
        return reading;
    };
    let loaded = reading["answer"] == "session/load";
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
            "sessionId": if loaded { Value::Null } else { reading["result"]["sessionId"].clone() },
            "models": plain(&choices["models"]),
            "currentModelId": choices["currentModelId"],
            "modes": plain(&choices["modes"]),
            "currentModeId": choices["currentModeId"],
        },
    })
}

fn update_of(line: &AgentLine) -> &SessionUpdate {
    match line.said() {
        Ok(AgentSaid::Tells(AgentNews::Update { update, .. })) => update,
        other => panic!("no update: {other:?}"),
    }
}

fn told(update: &str) -> AgentLine {
    AgentLine::read(format!(
        r#"{{"jsonrpc":"2.0","method":"session/update","params":{{"sessionId":"s1","update":{update}}}}}"#
    ))
}

#[test]
fn an_update_of_an_unknown_kind_is_kept_whole_with_its_line() {
    let sent = r#"{"sessionUpdate":"moon_phase","lit":0.98,"phase":"full"}"#;
    let line = told(sent);
    let SessionUpdate::Unknown(kept) = update_of(&line) else {
        panic!("it was read as {:?}", update_of(&line));
    };
    assert_eq!(kept.text(), sent);
    assert!(line.raw().contains(sent));
}

#[test]
fn a_line_cut_anywhere_is_no_message_and_keeps_its_text() {
    let whole =
        told(r#"{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"é"}}"#);
    let whole = whole.raw();
    for (at, _) in whole.char_indices().skip(1) {
        let cut = AgentLine::read(whole[..at].to_string());
        assert_eq!(cut.said(), Err(Unread::NotJson), "{}", cut.raw());
        assert_eq!(cut.raw(), &whole[..at]);
    }
}

#[test]
fn a_line_is_too_long_one_byte_past_the_limit() {
    let line = |bytes: usize| {
        let empty = r#"{"method":""}"#;
        format!(r#"{{"method":"{}"}}"#, "x".repeat(bytes - empty.len()))
    };
    assert!(AgentLine::read(line(LONGEST_LINE_BYTES)).said().is_ok());
    let bytes = LONGEST_LINE_BYTES + 1;
    let over = AgentLine::read(line(bytes));
    assert_eq!(over.said(), Err(Unread::TooLong { bytes }));
    assert_eq!(over.raw(), "");
}

#[test]
fn a_member_of_another_shape_reads_as_absent_and_the_rest_is_read() {
    let line = told(
        r#"{"sessionUpdate":"tool_call","toolCallId":"t1","title":["x"],"kind":{},"status":7,"locations":"a","rawInput":null}"#,
    );
    let read = ToolCall {
        tool_call_id: Some(ToolCallId::new("t1")),
        raw_input: Some(Json::of(RawValue::NULL)),
        ..ToolCall::default()
    };
    assert_eq!(update_of(&line), &SessionUpdate::ToolCall(Box::new(read)));
}

/// `serde` fills a struct from an array by position, which would make a permission of a list.
#[test]
fn an_array_is_never_read_as_an_object() {
    let line = AgentLine::read(r#"["2.0",7,"session/request_permission",{}]"#.to_string());
    assert_eq!(line.said(), Err(Unread::NotAMessage));

    let line = AgentLine::read(
        r#"{"id":7,"method":"session/request_permission","params":{"options":[["allow","allow_once"]],"toolCall":["t1"]}}"#
            .to_string(),
    );
    let Ok(AgentSaid::Asks {
        ask: AgentAsk::Permission(request),
        ..
    }) = line.said()
    else {
        panic!("no request: {line:?}");
    };
    assert_eq!(request.options, Some(Vec::new()));
    assert_eq!(request.tool_call, None);

    let listed = Answer::Result(serde_json::from_str(r#"["s1"]"#).expect("JSON"));
    assert_eq!(listed.result(), Ok(Opened::default()));
}

/// An agent waits for the answer, so a request must keep its id whatever else is wrong with it.
#[test]
fn a_request_in_an_unknown_shape_can_still_be_answered() {
    let deep = format!("{}{}", "[".repeat(5_000), "]".repeat(5_000));
    for params in [
        "null",
        "7",
        "[]",
        deep.as_str(),
        r#"{"toolCall":{"title":"\ud83d"}}"#,
    ] {
        for id in ["0", r#""ask-2""#, "1.5", r#"{"odd":true}"#] {
            let line = AgentLine::read(format!(
                r#"{{"id":{id},"id":{id},"method":"session/request_permission","params":{params}}}"#
            ));
            let Ok(AgentSaid::Asks {
                id: asked,
                ask: AgentAsk::Permission(request),
            }) = line.said()
            else {
                panic!("{params} is no request: {line:?}");
            };
            assert_eq!(request.options, None);
            let answer = AtlasSaid::Answers {
                id: asked.clone(),
                answer: AtlasAnswer::Permission(PermissionOutcome::Cancelled),
            };
            let expected = format!(
                r#"{{"jsonrpc":"2.0","id":{id},"result":{{"outcome":{{"outcome":"cancelled"}}}}}}"#
            );
            assert_eq!(answer.line().expect("a line"), expected);
        }
    }
}

#[test]
fn half_an_emoji_is_replaced_and_no_other_character_is_touched() {
    for (sent, read) in [
        (r"\ud83d", "\u{fffd}"),
        (r"\ude00\ud83d", "\u{fffd}\u{fffd}"),
        (r"a \uD83D\ud83d\ude00 b", "a \u{fffd}\u{1f600} b"),
        (r"\\ud83d", r"\ud83d"),
        (r"\\\ud83d", "\\\u{fffd}"),
        (r"\u00e9 \ud7ff", "\u{e9} \u{d7ff}"),
    ] {
        let line = told(&format!(
            r#"{{"sessionUpdate":"agent_message_chunk","content":{{"text":"{sent}"}}}}"#
        ));
        let SessionUpdate::AgentMessageChunk(chunk) = update_of(&line) else {
            panic!("no chunk: {line:?}");
        };
        let text = chunk
            .content
            .as_ref()
            .and_then(|content| content.text.as_deref());
        assert_eq!(text, Some(read), "{sent}");
    }
}

#[test]
fn a_member_atlas_does_not_send_is_refused_in_its_own_lines() {
    for line in [
        r#"{"jsonrpc":"2.0","id":1,"method":"session/list","params":{"cwd":"/w","cursor":"x"}}"#,
        r#"{"jsonrpc":"2.0","id":1,"method":"session/new","params":{"cwd":"/w","mcpServers":[{"name":"a","url":"u"}]}}"#,
        r#"{"jsonrpc":"2.0","id":1,"method":"session/fork","params":{}}"#,
        r#"{"jsonrpc":"2.0","id":1,"result":{"outcome":{"outcome":"allowed"}}}"#,
    ] {
        assert!(AtlasSaid::read(line).is_err(), "{line}");
    }
}

#[test]
fn a_value_that_may_be_a_token_is_never_printed() {
    let server = ServerValue::Stated {
        name: "TOKEN".to_string(),
        value: SettingValue("s3cret".to_string()),
    };
    assert!(!format!("{server:?}").contains("s3cret"));
}
