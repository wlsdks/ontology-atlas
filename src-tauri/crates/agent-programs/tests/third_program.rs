//! What a third program costs, and what a program with no recording gets: one value, and no other edit.

#![expect(clippy::panic, reason = "a question that does not read fails its test")]

use agent_programs::{
    Adapter, AskedFor, ModeHabits, ModeKind, ModeNews, NamedIn, NobodyTold, OpensIn, Program,
    Requests, RunningTurn, SignsIn, Stated, adapter_of,
};
use agent_protocol::{ModeChoice, ModeId, PermissionRequest};
use serde_json::{Value, json};

/// A program that is not there: it names its tool in a field of its own, calls the argument with the
/// path `target`, and asks in the mode `careful`.
const LANTERN: Program = Program {
    id: "lantern-acp",
    name: "Lantern",
    provider: "Lamp",
    command: "lantern",
    signs_in: SignsIn::InATerminal("lantern in"),
    settings_make_it_ask: false,
    reads_servers_from: None,
    adapter: Adapter {
        modes: ModeHabits {
            news: ModeNews::MaybeNone,
            asks: &["careful"],
            never_asks: &["free"],
        },
        asking_mode: Some("careful"),
        tool_name: |call| call.meta.as_ref()?.member("lantern")?.word(),
        requests: Requests {
            path_arguments: &["target"],
            ..Requests::UNKNOWN
        },
        ..Adapter::UNKNOWN
    },
};

fn request(params: &Value) -> PermissionRequest {
    serde_json::from_str(&params.to_string()).expect("a request")
}

fn stated(adapter: &Adapter, call: &Value) -> Stated {
    match adapter.read(&request(&json!({ "toolCall": call })), None) {
        Ok(AskedFor::Stated(stated)) => *stated,
        other => panic!("{call}: {other:?}"),
    }
}

fn kind(adapter: &Adapter, mode: &str) -> ModeKind {
    let offered: Vec<ModeChoice> =
        serde_json::from_str(&json!([{ "id": mode }]).to_string()).expect("a list of modes");
    adapter.modes.kind(&offered, &ModeId::new(mode))
}

#[test]
fn a_third_program_is_one_value() {
    let adapter = &LANTERN.adapter;
    let asked = stated(
        adapter,
        &json!({
            "kind": "edit", "title": "Light it", "_meta": { "lantern": "Light" },
            "rawInput": { "target": "/work/a.md", "path": "/elsewhere" },
        }),
    );
    let tool = asked.tool.expect("a tool");
    assert_eq!(
        (tool.name.as_str(), tool.named_in),
        ("Light", NamedIn::ItsField)
    );
    assert_eq!(asked.path.as_deref(), Some("/work/a.md"));
    assert_eq!(kind(adapter, "careful"), ModeKind::Asks);
    assert_eq!(kind(adapter, "free"), ModeKind::NeverAsks);
    assert_eq!(kind(adapter, "default"), ModeKind::Unchecked);
}

#[test]
fn a_program_with_no_recording_is_trusted_with_nothing() {
    let unknown = adapter_of(LANTERN.id);
    for mode in ["default", "plan", "read-only", "careful", "agent"] {
        assert_eq!(kind(&unknown, mode), ModeKind::Unchecked, "{mode}");
    }
    assert_eq!(unknown.asking_mode, None);
    assert_eq!(unknown.opens_in, OpensIn::LastSeen);
    assert_eq!(unknown.modes.news, ModeNews::BeforeTheAnswer);
    assert_eq!(unknown.running_turn, RunningTurn::GoesOnUnasked);
}

#[test]
fn a_program_with_no_recording_is_read_by_the_protocol_alone() {
    let unknown = adapter_of(LANTERN.id);
    let titled = stated(
        &unknown,
        &json!({
            "title": "mcp__atlas-vault__list_concepts", "kind": "other",
            "_meta": { "claudeCode": { "toolName": "mcp__atlas-vault__list_concepts" } },
        }),
    );
    assert_eq!(titled.tool, None, "a title is words for a person");
    let named = stated(&unknown, &json!({ "name": "look", "title": "Look" }));
    let tool = named.tool.expect("a tool");
    assert_eq!(
        (tool.name.as_str(), tool.named_in),
        ("look", NamedIn::ItsField)
    );
}

#[test]
fn input_nobody_can_read_is_never_an_empty_input() {
    let deep = format!("{}1{}", r#"{"a":"#.repeat(200), "}".repeat(200));
    for input in ["\"rm -rf build\"", "[1]", "7", r#"{"size":1e400}"#, &deep] {
        let line = format!(r#"{{"toolCall":{{"title":"Go?","rawInput":{input}}}}}"#);
        let request: PermissionRequest = serde_json::from_str(&line).expect("a request");
        for id in ["claude-acp", "codex-acp", LANTERN.id] {
            assert_eq!(
                adapter_of(id).read(&request, None),
                Ok(AskedFor::Unreadable),
                "{input}"
            );
        }
    }
    let no_input = stated(
        &Adapter::UNKNOWN,
        &json!({ "title": "Go?", "rawInput": null }),
    );
    assert!(no_input.arguments.is_empty());
}

#[test]
fn a_server_that_asks_through_its_program_is_named() {
    let codex = adapter_of("codex-acp");
    let asked = |id: &str| {
        stated(
            &codex,
            &json!({
                "toolCallId": id, "kind": "other", "rawInput": { "serverName": "ontology-atlas" },
                "content": [{ "type": "content", "content": { "type": "text", "text": "Apply it?" } }],
            }),
        )
    };
    let passed_on = asked("elicitation-ontology-atlas");
    assert_eq!(passed_on.asked_by.as_deref(), Some("ontology-atlas"));
    assert_eq!(passed_on.title.as_deref(), Some("Apply it?"));
    assert_eq!((passed_on.tool, passed_on.of_call), (None, None));
    assert_eq!(asked("call-1").asked_by, None);

    let marked = json!({
        "_meta": { "is_mcp_tool_approval": true }, "toolCall": { "toolCallId": "call-1" },
    });
    assert_eq!(codex.read(&request(&marked), None), Err(NobodyTold));
}

#[test]
fn a_server_is_named_only_where_the_name_is_cut_in_one_way() {
    for (name, server) in [
        ("mcp__lamps__read", Some("lamps")),
        ("mcp__lamps__read__all", None),
        ("mcp__lamps__", None),
        ("mcp____read", None),
        ("Read", None),
    ] {
        let tool = stated(&Adapter::UNKNOWN, &json!({ "name": name })).tool;
        assert_eq!(tool.expect("a tool").server.as_deref(), server, "{name}");
    }
}
