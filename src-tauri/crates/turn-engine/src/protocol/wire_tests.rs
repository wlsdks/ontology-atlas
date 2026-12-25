//! The goldens of `tests/goldens/`: what the page's client said, heard and made of it.

use std::collections::{BTreeSet, HashMap};

use serde::de::IgnoredAny;
use serde_json::value::RawValue;
use serde_json::{Map, Value, json};

use super::*;
use crate::limits::{LINE_FRONT_BYTES, LONGEST_LINE_BYTES};

macro_rules! goldens {
    ($($name:literal),* $(,)?) => {
        [$(($name, include_str!(concat!("../../tests/goldens/", $name, ".trace")))),*]
    };
}

const GOLDENS: [(&str, &str); 15] = goldens![
    "agent-errors",
    "broken-lines",
    "claude-history",
    "codex-history",
    "odd-shapes",
    "permission-answers",
    "permission-correlated",
    "permission-names",
    "permission-programs",
    "start",
    "turn-allowed",
    "turn-cancelled",
    "turn-refused",
    "unknown",
    "updates",
];

/// Lines of a real program, which the page never read here: they hold the types and no reading.
const PROGRAMS: [(&str, &str); 38] = goldens![
    "programs/claude-agent-acp-0.119.2/allow-sent-after-cancel",
    "programs/claude-agent-acp-0.119.2/background-agent-asks-inside-the-turn",
    "programs/claude-agent-acp-0.119.2/background-agent-behind-a-card-then-speech-after-the-turn",
    "programs/claude-agent-acp-0.119.2/cancel-after-a-full-pipe",
    "programs/claude-agent-acp-0.119.2/cancel-and-card-answered-cancelled",
    "programs/claude-agent-acp-0.119.2/cancel-and-card-not-answered",
    "programs/claude-agent-acp-0.119.2/cancel-glued-to-a-broken-line",
    "programs/claude-agent-acp-0.119.2/cancel-on-the-heels-of-allow",
    "programs/claude-agent-acp-0.119.2/cancel-while-atlas-does-not-read",
    "programs/claude-agent-acp-0.119.2/cancel-withdraws-a-background-agents-card",
    "programs/claude-agent-acp-0.119.2/cancelled-answer-without-a-cancel",
    "programs/claude-agent-acp-0.119.2/card-with-no-turn-open",
    "programs/claude-agent-acp-0.119.2/eight-reads-held-behind-a-card",
    "programs/claude-agent-acp-0.119.2/killed-while-text-streams",
    "programs/claude-agent-acp-0.119.2/killed-with-a-card-open",
    "programs/claude-agent-acp-0.119.2/loaded-after-the-kill",
    "programs/claude-agent-acp-0.119.2/loaded-after-the-second-kill",
    "programs/claude-agent-acp-0.119.2/mode-narrowed-in-the-turn",
    "programs/claude-agent-acp-0.119.2/start",
    "programs/claude-agent-acp-0.119.2/tool-server-calls",
    "programs/claude-agent-acp-0.119.2/two-writes-in-one-message",
    "programs/codex-acp-2.18.0/allow-sent-after-cancel",
    "programs/codex-acp-2.18.0/cancel-after-a-full-pipe",
    "programs/codex-acp-2.18.0/cancel-and-card-answered-cancelled",
    "programs/codex-acp-2.18.0/cancel-and-card-not-answered",
    "programs/codex-acp-2.18.0/cancel-on-the-heels-of-allow",
    "programs/codex-acp-2.18.0/cancel-while-atlas-does-not-read",
    "programs/codex-acp-2.18.0/cancelled-answer-without-a-cancel",
    "programs/codex-acp-2.18.0/killed-while-text-streams",
    "programs/codex-acp-2.18.0/killed-with-a-card-open",
    "programs/codex-acp-2.18.0/loaded-after-text-was-cut",
    "programs/codex-acp-2.18.0/loaded-after-the-kill",
    "programs/codex-acp-2.18.0/mode-narrowed-in-the-turn",
    "programs/codex-acp-2.18.0/refused",
    "programs/codex-acp-2.18.0/start",
    "programs/codex-acp-2.18.0/tool-server-calls",
    "programs/codex-acp-2.18.0/two-writes-in-one-message",
    "programs/codex-acp-2.18.0/work-after-the-turn",
];

/// A cancel Atlas would have written behind half a line: broken on purpose, so no line of Atlas.
const GLUED: &str = "programs/claude-agent-acp-0.119.2/cancel-glued-to-a-broken-line";

fn all_goldens() -> impl Iterator<Item = (&'static str, &'static str)> {
    GOLDENS.into_iter().chain(PROGRAMS)
}

/// The members with a value that these types leave in the line, because nothing of the page reads
/// them, and the shapes the page drops too.
const LEFT_IN_THE_LINE: [&str; 37] = [
    // An option whose kind is no word, and a plan of lists: the page reads neither.
    "permission.options.{kind,optionId}",
    "permission.options.{name}",
    "result.agentCapabilities.loadSession",
    "result.agentCapabilities.promptCapabilities",
    "result.agentCapabilities.sessionCapabilities.list",
    "result.agentInfo",
    "result.authMethods",
    "result.protocolVersion",
    "update.availableCommands.input",
    "update.content",
    "update.entries",
    "update.locations.line",
    "update.locations.{line}",
    "update.title",
    // Only a real program sent these; Atlas acts on none.
    "result._meta",
    "result.agentCapabilities._meta",
    "result.agentCapabilities.auth",
    "result.agentCapabilities.mcpCapabilities",
    "result.agentCapabilities.providers",
    "result.agentCapabilities.quota",
    "result.agentCapabilities.sessionCapabilities._meta",
    "result.agentCapabilities.sessionCapabilities.additionalDirectories",
    "result.agentCapabilities.sessionCapabilities.close",
    "result.agentCapabilities.sessionCapabilities.delete",
    "result.agentCapabilities.sessionCapabilities.fork",
    "result.agentCapabilities.sessionCapabilities.options",
    "result.agentCapabilities.sessionCapabilities.resume",
    "result.agentCapabilities.sessionCapabilities.status",
    "result.agentCapabilities.sessionCapabilities.title",
    "result.configOptions.type",
    "result.usage",
    "update._meta",
    "update.configOptions.type",
    "update.content._meta",
    // `Value` refuses their number or depth; what the types read of them is held to the page.
    "the line of request 13",
    "the line of request 14",
    "the line of request 15",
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
    serde_json::from_str(&whole_characters::in_json_text(
        json.trim_matches('\u{feff}'),
    ))
    .expect("JSON")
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
    let mut unread = Vec::new();
    for (name, golden) in all_goldens() {
        for entry in entries(golden) {
            let Entry::FromAtlas(line) = entry else {
                continue;
            };
            if name == GLUED && serde_json::from_str::<IgnoredAny>(line).is_err() {
                unread.push(line);
                continue;
            }
            let said =
                AtlasSaid::read(line).unwrap_or_else(|error| panic!("{name}: {error}: {line}"));
            let written = said.line().expect("a line");
            assert_eq!(value(&written), value(line), "{name}");
            lines += 1;
        }
    }
    assert!(lines > 90, "{lines} lines");
    assert_eq!(unread.len(), 1, "{unread:?}");
}

#[test]
fn every_message_of_an_agent_means_the_same_when_it_is_written_back_and_read_again() {
    let mut messages = 0;
    for (name, golden) in all_goldens() {
        for line in agent_lines(golden) {
            let Ok(said) = line.said() else { continue };
            let again = AgentLine::read(said.line().expect("a line"));
            assert_eq!(again.said(), Ok(said), "{name}: {}", line.raw());
            messages += 1;
        }
    }
    assert!(messages > 600, "{messages} messages");
}

#[test]
fn a_member_these_types_leave_in_the_line_is_on_the_list() {
    let mut left = BTreeSet::new();
    for (_, golden) in all_goldens() {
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
    let whole = whole_characters::in_json_text(raw.trim_matches('\u{feff}'));
    let Ok(line) = serde_json::from_str::<Value>(&whole) else {
        let AgentSaid::Asks { id, .. } = said else {
            panic!("only a request is scripted beyond a strict reader: {said:?}");
        };
        left.insert(format!("the line of request {}", id.0.text()));
        return;
    };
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
        AgentSaid::Tells(AgentNews::Withdraws(_)) | AgentSaid::CouldNotRead(_) => {
            assert_eq!(value(&said.line().expect("a line")), line);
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
        AtlasCall::SetConfigOption(_) => json!(answer.result::<ConfigOptions>()?),
        AtlasCall::SetModel(_) | AtlasCall::SetMode(_) => json!({}),
    };
    Ok(typed)
}

/// The members of `line` that `written` lacks or says otherwise; `null` says nothing. A row that
/// is gone is named by its members in braces.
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
        let mut told = Told::new();
        let mut read = Vec::new();
        let mut page = Vec::new();
        for entry in entries(golden) {
            match entry {
                Entry::FromAtlas(line) => note_call(&mut calls, line),
                Entry::FromAgent(line) => {
                    read.extend(reading(&AgentLine::read(line), &calls, &mut told));
                }
                Entry::Reading(reading) => page.push(as_the_wire_says(reading)),
            }
        }
        assert_eq!(read, page, "{name}");
    }
}

fn reading(line: &AgentLine, calls: &HashMap<CallId, AtlasCall>, told: &mut Told) -> Option<Value> {
    note_tool(told, line);
    match line.said() {
        Err(Unread::NotJson) => Some(json!({ "notice": "unparsable" })),
        Err(Unread::Blank | Unread::NotAMessage | Unread::TooLong { .. })
        | Ok(
            AgentSaid::Tells(AgentNews::Unknown(_) | AgentNews::Withdraws(_))
            | AgentSaid::CouldNotRead(_),
        ) => None,
        Ok(AgentSaid::Asks { id, ask }) => Some(match ask {
            AgentAsk::Permission(request) => ask_reading(id, request, told),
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

/// The tools an agent told of before it asked: the one identity of a call whose request names none.
type Told = HashMap<ToolCallId, Value>;

fn note_tool(told: &mut Told, line: &AgentLine) {
    let Ok(AgentSaid::Tells(AgentNews::Update { update, .. })) = line.said() else {
        return;
    };
    let SessionUpdate::ToolCall(call) = update else {
        return;
    };
    if is_marked(call.meta.as_ref(), "is_mcp_tool_call")
        && let Some(id) = &call.tool_call_id
    {
        told.insert(id.clone(), parsed(call.raw_input.as_ref()));
    }
}

fn parsed(json: Option<&Json>) -> Value {
    json.map_or(Value::Null, |json| json.parse().expect("JSON"))
}

fn ask_reading(id: &RequestId, request: &PermissionRequest, told: &Told) -> Value {
    let call = asked_call(request);
    let tool = call.tool_call_id.as_ref().and_then(|id| told.get(id));
    let is_approval = is_marked(request.meta.as_ref(), "is_mcp_tool_approval");
    if is_approval && tool.is_none() {
        return json!({ "notice": "permission-context-missing:mcp-tool-approval" });
    }
    let tool = tool.filter(|_| is_approval);
    let stated = call.locations.iter().flatten();
    let mut stated: Vec<&str> = stated.map(|location| location.path.as_str()).collect();
    let mut seen = BTreeSet::new();
    stated.retain(|path| seen.insert(*path));
    let is_edit = call.kind == Some(ToolKind::Edit);
    let options = request.options.iter().flatten();
    let options: Vec<Value> = options
        .map(|option| {
            json!({ "optionId": option.option_id, "kind": option.kind, "name": option.name })
        })
        .collect();
    json!({
        "ask": value(id.0.text()),
        "sessionId": request.session_id,
        "title": call.title.clone().or_else(|| words_of(&call)),
        "toolCallId": call.tool_call_id,
        "toolName": tool.map_or_else(
            || json!(tool_name(&call, request)),
            |tool| {
                let part = |name: &str| tool[name].as_str().expect("a word");
                json!(format!("mcp__{}__{}", part("server"), part("tool")))
            },
        ),
        "toolKind": call.kind,
        "statedPaths": if is_edit { stated } else { Vec::new() },
        "rawInput": match (tool, &call.raw_input) {
            (Some(tool), _) => tool["arguments"].clone(),
            (None, Some(input)) => parsed(Some(input)),
            (None, None) => json!({}),
        },
        "options": options,
    })
}

fn asked_call(request: &PermissionRequest) -> ToolCall {
    match &request.tool_call {
        AskedCall::Stated(call) => (**call).clone(),
        AskedCall::Unstated | AskedCall::Unreadable(_) => ToolCall::default(),
    }
}

fn words_of(call: &ToolCall) -> Option<String> {
    call.content.iter().flatten().find_map(|content| {
        let text = content.block()?.text?;
        let text = text.trim();
        (!text.is_empty()).then(|| text.to_string())
    })
}

fn at(meta: Option<&Meta>, path: &[&str]) -> Option<Meta> {
    path.iter()
        .try_fold(meta?.clone(), |meta, name| meta.member(name))
}

fn is_marked(meta: Option<&Meta>, mark: &str) -> bool {
    at(meta, &[mark]).is_some_and(|mark| mark.is_true())
}

fn word_at(meta: Option<&Meta>, path: &[&str]) -> Option<String> {
    at(meta, path)?.word()
}

/// The name an Allow may rest on, by the page's rule (`permission-request.ts`): the program's own
/// field, then what an `allow_always` would allow, and a title only where nothing else speaks.
fn tool_name(call: &ToolCall, request: &PermissionRequest) -> Option<String> {
    let meta = call.meta.as_ref();
    let own = word_at(meta, &["claudeCode", "toolName"]);
    let name = call.name.clone();
    let agree = own.is_none() || name.is_none() || own == name;
    let is_configured = word_at(meta, &["claudeCode", "mcpServer", "source"]).is_some();
    let stated = own.or(name);
    let trusted = stated.as_ref().filter(|_| agree);
    let trusted = trusted.filter(|name| !(is_configured && name.starts_with("mcp__")));
    if let Some(name) = trusted {
        return Some(name.clone());
    }
    let title = call.title.clone();
    let words = title.clone().filter(|title| !title.starts_with("mcp__"));
    if stated.is_some() {
        return words;
    }
    let options = request.options.iter().flatten();
    let changes = options.filter_map(|option| at(option.meta.as_ref(), &["permission", "changes"]));
    let targets = changes.flat_map(|changes| changes.rows());
    let targets = targets.filter_map(|change| change.member("targets"));
    let mut targets = targets.flat_map(|targets| targets.rows());
    let targeted = targets.find_map(|target| {
        let target = Some(&target);
        word_at(target, &["type"]).filter(|kind| kind == "tool")?;
        word_at(target, &["toolName"])
    });
    let is_command = call.kind == Some(ToolKind::Execute);
    targeted.or(if is_command { words } else { title })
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
    let own = word_at(call.meta.as_ref(), &["claudeCode", "toolName"]);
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

fn answer_reading(call: &AtlasCall, answer: &Answer) -> Option<Value> {
    let accepted = matches!(answer, Answer::Result(_));
    let (name, read) = match call {
        AtlasCall::Initialize(_) => {
            let takes = answer.result::<Initialized>().ok()?.takes_system_prompt();
            return Some(json!({ "answer": "initialize", "takesSystemPrompt": takes }));
        }
        AtlasCall::SetModel(_) => ("session/set_model", Ok(json!(accepted))),
        AtlasCall::SetMode(_) => ("session/set_mode", Ok(json!(accepted))),
        AtlasCall::SetConfigOption(_) => ("session/set_config_option", Ok(json!(accepted))),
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

/// A reading of the page without what it decided beyond the line: whether it asked, which modes are
/// safe, and the id it asked for where an agent names none.
fn as_the_wire_says(mut reading: Value) -> Value {
    if let Some(asked) = reading
        .as_object_mut()
        .filter(|read| read.contains_key("reviewKind"))
    {
        asked.remove("reviewKind");
        asked.remove("writerCorrelation");
        if let Some(id) = asked.remove("allowed") {
            asked.insert("ask".to_string(), id);
        }
    }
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

fn program(case: &str) -> &'static str {
    let named = |(name, _): &(&str, &str)| name.ends_with(&format!("/{case}"));
    let (_, golden) = PROGRAMS.into_iter().find(named).expect("a golden");
    golden
}

/// One withdraws a card in the turn, one after the turn's own answer.
#[test]
fn a_program_takes_back_the_card_it_asked() {
    for case in [
        "cancel-and-card-not-answered",
        "cancel-withdraws-a-background-agents-card",
    ] {
        let mut asked = Vec::new();
        let mut withdrawn = Vec::new();
        for line in agent_lines(program(case)) {
            match line.said() {
                Ok(AgentSaid::Asks { id, .. }) => asked.push(id.clone()),
                Ok(AgentSaid::Tells(AgentNews::Withdraws(back))) => {
                    withdrawn.push(back.request_id.clone());
                }
                _ => {}
            }
        }
        assert_eq!(withdrawn.len(), 1, "{case}");
        assert!(asked.contains(&withdrawn[0]), "{case}: {withdrawn:?}");
    }
}

#[test]
fn a_line_the_program_could_not_read_is_answered_without_a_name() {
    let lines = agent_lines(program("cancel-glued-to-a-broken-line"));
    let mut codes = lines.iter().filter_map(|line| match line.said() {
        Ok(AgentSaid::CouldNotRead(error)) => error.code(),
        _ => None,
    });
    assert_eq!(codes.next(), Some(-32700));
    assert_eq!(codes.next(), None);
}

/// The program answers `session/set_mode` and says where it is only here.
#[test]
fn a_move_to_another_mode_is_read_from_the_options() {
    let lines = agent_lines(program("mode-narrowed-in-the-turn"));
    let modes = lines.iter().filter_map(|line| match line.said() {
        Ok(AgentSaid::Tells(AgentNews::Update {
            update: SessionUpdate::ConfigOptionUpdate(told),
            ..
        })) => told
            .config_options
            .iter()
            .flatten()
            .find(|option| option.category == Some(ConfigCategory::Mode))
            .and_then(|option| option.current_value.clone()),
        _ => None,
    });
    let modes: Vec<ConfigValue> = modes.collect();
    let at = |mode: &str| modes.iter().position(|told| told.as_str() == mode);
    assert!(at("acceptEdits") < at("default"), "{modes:?}");
    assert!(at("acceptEdits").is_some(), "{modes:?}");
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
        assert_eq!(cut.said(), Err(&Unread::NotJson), "{}", cut.raw());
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
    assert_eq!(over.said(), Err(&Unread::TooLong { bytes, ask: None }));
    assert_eq!(over.raw(), "");
}

/// Its agent waits, and only the id can end the wait.
#[test]
fn a_request_too_long_to_read_keeps_its_id() {
    let of = |front: &str| {
        let line = format!("{front}{}\"}}}}", "é".repeat(LONGEST_LINE_BYTES / 2));
        match AgentLine::read(line).said() {
            Err(Unread::TooLong { ask, .. }) => ask.clone(),
            other => panic!("it is too long: {other:?}"),
        }
    };
    let ask = |id: &str| {
        Some(LongAsk {
            id: RequestId(serde_json::from_str(id).expect("an id")),
            method: "session/request_permission".to_string(),
        })
    };
    let asks = r#""method":"session/request_permission","params":{"x":""#;
    assert_eq!(
        of(&format!(r#"{{"jsonrpc":"2.0","id":"a-7",{asks}"#)),
        ask(r#""a-7""#)
    );
    let late = r#"{"method":"session/request_permission","id":0,"params":{"x":""#;
    assert_eq!(of(late), ask("0"));
    assert_eq!(of(&format!("{{{asks}")), None);
    // A number the edge cuts reads as another request's id.
    let start = r#"{"method":"session/request_permission","id":"#;
    let blank = " ".repeat(LINE_FRONT_BYTES - start.len() - 2);
    let cut = format!(r#"{start}{blank}1234,"params":{{"x":""#);
    assert_eq!(&cut[LINE_FRONT_BYTES - 2..LINE_FRONT_BYTES + 2], "1234");
    assert_eq!(of(&cut), None);
    assert_eq!(of(&format!(r#"{{"id":null,{asks}"#)), None);
    assert_eq!(of(r#"{"id":7,"result":{"x":""#), None);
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
    assert_eq!(line.said(), Err(&Unread::NotAMessage));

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
    let AskedCall::Unreadable(stated) = &request.tool_call else {
        panic!("a list is no call: {:?}", request.tool_call);
    };
    assert_eq!(stated.text(), r#"["t1"]"#);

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

/// A member said twice must not erase the object it is in: an Allow would then rest on nothing.
#[test]
fn of_a_member_said_twice_the_last_stands_at_every_level() {
    let line = told(
        r#"{"sessionUpdate":"plan","sessionUpdate":"tool_call_update","title":"a","title":"b",
        "status":"pending","status":"failed","content":[{"type":"diff","type":"content",
        "content":{"type":"text","text":"a","text":"b"}}],"locations":[{"path":"a","path":"b"}]}"#,
    );
    let SessionUpdate::ToolCallUpdate(call) = update_of(&line) else {
        panic!("the last kind stands: {line:?}");
    };
    assert_eq!(call.title.as_deref(), Some("b"));
    assert_eq!(call.status, Some(ToolStatus::Failed));
    let words = call.content.as_ref().and_then(|content| content[0].block());
    assert_eq!(words.and_then(|block| block.text).as_deref(), Some("b"));
    assert_eq!(
        call.locations
            .as_ref()
            .map(|places| places[0].path.as_str()),
        Some("b")
    );
}

#[test]
fn an_id_goes_back_letter_for_letter() {
    for id in [r#""half \ud83d""#, r#""\u0061""#, "1.0", "0"] {
        let line = format!(r#"{{"id":{id},"method":"fs/read_text_file","params":"\ud83d"}}"#);
        let line = AgentLine::read(line);
        let Ok(AgentSaid::Asks { id: read, .. }) = line.said() else {
            panic!("a request: {line:?}");
        };
        let answer = AtlasSaid::Answers {
            id: read.clone(),
            answer: AtlasAnswer::NotOffered(NotOffered::method("fs/read_text_file")),
        };
        let answer = answer.line().expect("a line");
        assert!(answer.contains(&format!(r#""id":{id},"#)), "{answer}");
    }
}

/// What a judge cannot read it must ask about; the request itself still stands.
#[test]
fn an_input_too_deep_to_parse_is_an_error_and_never_an_empty_input() {
    let deep = format!("{}1{}", r#"{"a":"#.repeat(200), "}".repeat(200));
    let line = AgentLine::read(format!(
        r#"{{"id":1,"method":"session/request_permission","params":{{"toolCall":{{"rawInput":{deep}}}}}}}"#
    ));
    let Ok(AgentSaid::Asks {
        ask: AgentAsk::Permission(request),
        ..
    }) = line.said()
    else {
        panic!("a permission request: {line:?}");
    };
    let input = asked_call(request).raw_input.expect("its input");
    assert!(input.parse::<Value>().is_err());
}
