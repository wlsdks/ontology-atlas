//! The types held to every line of `tests/goldens/`.

use proptest::prelude::*;
use std::collections::{BTreeSet, HashMap};

use serde::de::IgnoredAny;
use serde_json::value::RawValue;
use serde_json::{Map, Value, json};

use super::*;
use crate::limits::{LINE_FRONT_BYTES, LONGEST_LINE_BYTES};
use crate::test_goldens::{Entry, GLUED, PROGRAMS, all_goldens, entries, value};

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
            let mut said = said.clone();
            if let AgentSaid::Asks {
                ask: AgentAsk::Permission(request),
                ..
            } = &mut said
            {
                // As it was sent: written back, it has another order and one of each member.
                request.whole = None;
            }
            let again = AgentLine::read(said.line().expect("a line"));
            let mut again = again.into_said();
            if let Ok(AgentSaid::Asks {
                ask: AgentAsk::Permission(request),
                ..
            }) = &mut again
            {
                request.whole = None;
            }
            assert_eq!(again, Ok(said), "{name}: {}", line.raw());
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

proptest! {
    #![proptest_config(ProptestConfig { cases: 1000, failure_persistence: None, ..ProptestConfig::default() })]

    /// An answer under another id would leave the agent waiting, or answer another question.
    #[test]
    fn the_front_of_a_line_names_the_id_of_the_whole_line_or_none(
        members in Just(vec![
            ("jsonrpc", vec!["\"2.0\""]),
            ("id", vec!["0", "17", "-3", "1.5", "\"\"", "\"17\"", "\"a\\\"b\"", "\"a\\ud83d\"", "\"한\"", "null", "{\"id\":4}"]),
            ("method", vec!["\"session/request_permission\"", "\"x\"", "\"\\u0078\"", "null", "5"]),
            ("params", vec!["{}", "null", "[]", "{\"id\":99,\"method\":\"y\"}", "{\"x\":\"\\ud83d }, \\\"id\\\":98\"}"]),
            ("more", vec!["true", "{\"id\":[97]}"]),
        ]).prop_shuffle(),
        picks in proptest::collection::vec(0..60_usize, 5),
        said in 1..=5_usize,
        gap in proptest::sample::select(vec!["", " ", "\t "]),
    ) {
        let mut line = String::from("{");
        // The id counts once the name of the member after it stands there.
        let mut told_by = usize::MAX;
        for ((name, values), pick) in members.iter().zip(&picks).take(said) {
            if line.len() > 1 {
                line.push(',');
            }
            line.push_str(&format!("{gap}\"{name}\""));
            told_by = told_by.min(line.len());
            line.push_str(&format!("{gap}:{gap}{}{gap}", values[pick % values.len()]));
            if matches!(*name, "id" | "method") {
                told_by = usize::MAX;
            }
        }
        line.push('}');
        let whole = match AgentLine::read(line.clone()).into_said() {
            Ok(AgentSaid::Asks { id, .. }) => Some(id),
            Ok(_) | Err(Unread::NotAMessage) => None,
            Err(refused) => panic!("{line} is JSON: {refused:?}"),
        };
        for (cut, _) in line.char_indices() {
            let front = AgentLine::too_long(&line[..cut], line.len());
            let Err(Unread::TooLong { ask, .. }) = front.into_said() else {
                panic!("it is too long");
            };
            let named = ask.map(|ask| ask.id);
            let may_be_unknown = named.is_none() && cut < told_by;
            prop_assert!(may_be_unknown || named == whole, "{named:?} in {:?} of {line}", &line[..cut]);
        }
    }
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
    let AskedCall::Stated(call) = &request.tool_call else {
        panic!("a stated call");
    };
    let input = call.raw_input.as_ref().expect("its input");
    assert!(input.parse::<Value>().is_err());
}
