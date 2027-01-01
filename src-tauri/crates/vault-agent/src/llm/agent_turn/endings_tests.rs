//! How a turn ends when the model stops short: at its output limit, for a reason the turn does
//! not know, or after reads past the folder budget. Run over in-memory fakes.

use serde_json::json;

use super::ordered_json::{self, Json};
use super::protocol::{
    AgentTurnEventBody, AgentTurnRequest, NoticeCode, ProviderName, TurnErrorCode,
};
use super::provider::AgentTool;
use super::rounds::{
    AGENT_ROUND_CAP, AGENT_TOOL_CALLS_PER_ROUND, AGENT_TURN_VAULT_CHAR_CAP, CONSTRUCTION_ROUND_CAP,
    CONSTRUCTION_VAULT_CHAR_CAP, Echo, Gate, Outbound, OutboundSend, Ports, SendFailure, Server,
    Sink, StopFlag, Tell, run_turn,
};
use super::tool_branches::{GateAnswer, GateQuestion, ServerReply};
use crate::vault_agent_tools::REPLY_CHAR_CAP;

enum Answers {
    /// Each send gets the next body.
    Scripted(Vec<String>),
    /// Every send that offers tools gets the same calls; one that offers none gets `closing`.
    ToolsUntilClosed { calls: String, closing: String },
}

/// Answers each send as scripted, and keeps every body it was sent.
struct Provider {
    answers: Answers,
    bodies: Vec<String>,
    tool_lists: Vec<bool>,
}

impl Outbound for Provider {
    fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
        self.bodies.push(send.body.to_string());
        let offers_tools = send.body.contains("Reads concepts.");
        self.tool_lists.push(offers_tools);
        let body = match &mut self.answers {
            Answers::Scripted(bodies) => {
                assert!(!bodies.is_empty(), "a send past the script");
                bodies.remove(0)
            }
            Answers::ToolsUntilClosed { calls, .. } if offers_tools => calls.clone(),
            Answers::ToolsUntilClosed { closing, .. } => closing.clone(),
        };
        Ok(Echo {
            status: 200,
            body,
            key_echoed: false,
            mentions_key: false,
        })
    }
}

/// One read tool whose every reply is `reply`; counts its calls.
struct Folder {
    reply: String,
    calls: usize,
}

impl Server for Folder {
    fn tools(&self) -> Vec<AgentTool> {
        vec![AgentTool {
            name: "get_concepts".into(),
            description: "Reads concepts.".into(),
            parameters: ordered_json::parse(r#"{"type":"object","properties":{}}"#).unwrap(),
            read_only: true,
            previews: false,
        }]
    }

    fn call(&mut self, _name: &str, _args: &Json) -> Result<ServerReply, String> {
        self.calls += 1;
        Ok(ServerReply {
            text: self.reply.clone(),
            is_error: false,
            wrote_nothing: false,
        })
    }

    fn folder_to_connect(&self, _project: Option<&str>) -> Option<String> {
        None
    }
}

struct SendEveryRead;

impl Gate for SendEveryRead {
    fn ask(&mut self, _question: &GateQuestion<'_>, _: &mut Tell<'_>) -> Option<GateAnswer> {
        Some(GateAnswer::Read { send: true })
    }
}

#[derive(Default)]
struct Events(Vec<AgentTurnEventBody>);

impl Sink for Events {
    fn emit(&mut self, event: super::protocol::AgentTurnEvent) {
        self.0.push(event.body);
    }
}

struct Ran {
    events: Vec<AgentTurnEventBody>,
    server_calls: usize,
    tool_lists: Vec<bool>,
}

fn run(provider: ProviderName, answers: Vec<String>, reply: &str) -> Ran {
    run_turn_of(provider, false, Answers::Scripted(answers), reply)
}

fn run_turn_of(provider: ProviderName, construction: bool, answers: Answers, reply: &str) -> Ran {
    let request = AgentTurnRequest {
        conversation_id: "conversation-1".into(),
        vault_path: "/vault".into(),
        provider,
        base_url: None,
        model: None,
        system: "system".into(),
        question: "Summarise these notes.".into(),
        screen_context_block: "<screen_context>\n</screen_context>".into(),
        construction,
    };
    let mut outbound = Provider {
        answers,
        bodies: Vec::new(),
        tool_lists: Vec::new(),
    };
    let mut server = Folder {
        reply: reply.to_string(),
        calls: 0,
    };
    let mut events = Events::default();
    run_turn(
        &request,
        Ports {
            outbound: &mut outbound,
            server: &mut server,
            gate: &mut SendEveryRead,
            sink: &mut events,
        },
        &StopFlag::default(),
    );
    if let Answers::Scripted(left) = &outbound.answers {
        assert_eq!(left.len(), 0, "scripted answers never asked for");
    }
    Ran {
        events: events.0,
        server_calls: server.calls,
        tool_lists: outbound.tool_lists,
    }
}

fn anthropic(content: &serde_json::Value, stop_reason: &str) -> String {
    json!({
        "id": "msg_test", "type": "message", "role": "assistant", "model": "claude-opus-5",
        "content": content, "stop_reason": stop_reason,
    })
    .to_string()
}

fn read_call(id: &str) -> serde_json::Value {
    json!({"type": "tool_use", "id": id, "name": "get_concepts", "input": {}})
}

/// The events past the `sent` totals, which every round adds.
fn without_totals(events: &[AgentTurnEventBody]) -> Vec<&AgentTurnEventBody> {
    events
        .iter()
        .filter(|event| !matches!(event, AgentTurnEventBody::Sent { .. }))
        .collect()
}

fn said(event: &AgentTurnEventBody) -> Option<String> {
    match event {
        AgentTurnEventBody::Text { paragraphs, .. } => Some(
            paragraphs
                .iter()
                .map(|paragraph| paragraph.text.as_str())
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        _ => None,
    }
}

fn notice_code(event: &AgentTurnEventBody) -> Option<NoticeCode> {
    match event {
        AgentTurnEventBody::Notice { code, .. } => Some(*code),
        _ => None,
    }
}

#[test]
fn an_answer_cut_at_the_output_limit_says_so_under_it() {
    let ran = run(
        ProviderName::Anthropic,
        vec![anthropic(
            &json!([{"type": "text", "text": "The plan ships the Library in"}]),
            "max_tokens",
        )],
        "",
    );
    let ending = without_totals(&ran.events);
    assert_eq!(ending.len(), 3, "{ending:?}");
    assert_eq!(said(ending[0]).unwrap(), "The plan ships the Library in");
    assert_eq!(notice_code(ending[1]), Some(NoticeCode::OutputLimit));
    assert_eq!(ending[2], &AgentTurnEventBody::Done);
}

#[test]
fn a_tool_call_cut_at_the_output_limit_never_runs() {
    for provider in [ProviderName::Anthropic, ProviderName::Openai] {
        let answer = match provider {
            ProviderName::Anthropic => anthropic(&json!([read_call("c1")]), "max_tokens"),
            _ => json!({"choices": [{
                "message": {"role": "assistant", "content": null, "tool_calls": [{
                    "id": "c1", "type": "function",
                    "function": {"name": "get_concepts", "arguments": "{}"}
                }]},
                "finish_reason": "length"
            }]})
            .to_string(),
        };
        let ran = run(provider, vec![answer], "");
        assert_eq!(ran.server_calls, 0, "{provider:?}");
        let ending = without_totals(&ran.events);
        assert_eq!(
            notice_code(ending[0]),
            Some(NoticeCode::OutputLimit),
            "{provider:?}"
        );
        assert_eq!(ending.last().unwrap(), &&AgentTurnEventBody::Done);
        assert!(
            !ran.events
                .iter()
                .any(|event| matches!(event, AgentTurnEventBody::ToolCall { .. })),
            "{provider:?}"
        );
    }
}

#[test]
fn a_stop_for_an_unknown_reason_with_nothing_to_show_is_its_own_error() {
    let malformed = json!({"candidates": [{"content": {"role": "model", "parts": []},
        "finishReason": "MALFORMED_FUNCTION_CALL"}]})
    .to_string();
    let ran = run(ProviderName::Gemini, vec![malformed], "");
    assert_eq!(
        without_totals(&ran.events),
        [&AgentTurnEventBody::Error {
            code: TurnErrorCode::ModelStopped,
            detail: Some("MALFORMED_FUNCTION_CALL".into()),
        }]
    );
}

#[test]
fn a_local_model_that_only_ever_answers_in_words_is_told_to_lack_the_tools() {
    let words = json!({"model": "m", "message": {"role": "assistant", "content": "I think so."},
        "choices": [{"message": {"role": "assistant", "content": "I think so."}, "finish_reason": "stop"}],
        "done": true, "done_reason": "stop"})
    .to_string();
    let ran = run(ProviderName::Local, vec![words.clone(), words], "");
    assert_eq!(ran.server_calls, 0);
    assert!(
        matches!(
            without_totals(&ran.events).last(),
            Some(AgentTurnEventBody::Error {
                code: TurnErrorCode::ModelWithoutTools,
                ..
            })
        ),
        "{:?}",
        ran.events
    );
}

#[test]
fn reads_past_the_folder_budget_are_answered_from_once_more_without_tools() {
    let long_note = "a".repeat(AGENT_TURN_VAULT_CHAR_CAP + 1);
    let ran = run(
        ProviderName::Anthropic,
        vec![
            anthropic(&json!([read_call("c1")]), "tool_use"),
            anthropic(
                &json!([{"type": "text", "text": "From what I read: the plan ships in Q3."}]),
                "end_turn",
            ),
        ],
        &long_note,
    );
    assert_eq!(ran.server_calls, 1);
    assert_eq!(
        ran.tool_lists,
        [true, false],
        "the closing request offers no tool"
    );
    let ending = without_totals(&ran.events);
    let n = ending.len();
    assert_eq!(
        said(ending[n - 3]).unwrap(),
        "From what I read: the plan ships in Q3."
    );
    assert_eq!(notice_code(ending[n - 2]), Some(NoticeCode::RoundCap));
    assert_eq!(ending[n - 1], &AgentTurnEventBody::Done);
}

/// A turn whose model makes `calls` reads a round for as long as it is given any tools.
fn run_without_end(construction: bool, calls: usize, reply: &str) -> Ran {
    let reads: Vec<_> = (0..calls)
        .map(|call| read_call(&format!("c{call}")))
        .collect();
    run_turn_of(
        ProviderName::Anthropic,
        construction,
        Answers::ToolsUntilClosed {
            calls: anthropic(&json!(reads), "tool_use"),
            closing: anthropic(
                &json!([{"type": "text", "text": "The shipping domain is still missing."}]),
                "end_turn",
            ),
        },
        reply,
    )
}

/// Every request but the last offers tools, and the turn ends with its notice.
fn assert_closed_at(ran: &Ran, requests: usize, cap: u32) {
    let mut with_tools = vec![true; requests];
    with_tools[requests - 1] = false;
    assert_eq!(ran.tool_lists, with_tools, "requests sent");
    let [
        ..,
        AgentTurnEventBody::Notice {
            code,
            round,
            cap: named,
        },
        AgentTurnEventBody::Done,
    ] = ran.events.as_slice()
    else {
        panic!("the turn ended without its notice");
    };
    assert_eq!(
        (*code, *round as usize, *named),
        (NoticeCode::RoundCap, requests, cap)
    );
}

#[test]
fn a_model_that_never_stops_gets_the_requests_the_screen_names_and_the_last_one_closes() {
    let full_reply = "a".repeat(REPLY_CHAR_CAP);
    for (construction, reply, cap) in [
        (true, full_reply.as_str(), CONSTRUCTION_ROUND_CAP),
        (false, "a", AGENT_ROUND_CAP),
    ] {
        let ran = run_without_end(construction, 1, reply);
        let requests = cap as usize;
        assert_eq!(ran.server_calls, requests - 1);
        assert_closed_at(&ran, requests, cap);
    }
}

#[test]
fn an_ordinary_turn_keeps_its_six_reading_rounds() {
    assert_eq!(run_without_end(false, 1, "a").server_calls, 6);
}

/// Each request sends again all that was read, on the person's own key.
#[test]
fn a_build_that_reads_sixteen_full_replies_a_round_closes_at_its_own_folder_budget() {
    let ran = run_without_end(
        true,
        AGENT_TOOL_CALLS_PER_ROUND,
        &"a".repeat(REPLY_CHAR_CAP),
    );
    let a_round = AGENT_TOOL_CALLS_PER_ROUND * REPLY_CHAR_CAP;
    let rounds = CONSTRUCTION_VAULT_CHAR_CAP / a_round + 1;
    assert_eq!(rounds, 5);
    assert_eq!(ran.server_calls, rounds * AGENT_TOOL_CALLS_PER_ROUND);
    assert_closed_at(&ran, rounds + 1, CONSTRUCTION_ROUND_CAP);
}

#[test]
fn a_closing_request_that_fails_after_the_folder_budget_shows_its_failure() {
    struct Failing<'a>(&'a mut Provider);
    impl Outbound for Failing<'_> {
        fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
            if matches!(&self.0.answers, Answers::Scripted(left) if left.is_empty()) {
                return Err(SendFailure::TimedOut);
            }
            self.0.send(send)
        }
    }

    let long_note = "a".repeat(AGENT_TURN_VAULT_CHAR_CAP + 1);
    let mut provider = Provider {
        answers: Answers::Scripted(vec![anthropic(&json!([read_call("c1")]), "tool_use")]),
        bodies: Vec::new(),
        tool_lists: Vec::new(),
    };
    let request = AgentTurnRequest {
        conversation_id: "conversation-1".into(),
        vault_path: "/vault".into(),
        provider: ProviderName::Anthropic,
        base_url: None,
        model: None,
        system: "system".into(),
        question: "Summarise these notes.".into(),
        screen_context_block: String::new(),
        construction: false,
    };
    let mut server = Folder {
        reply: long_note,
        calls: 0,
    };
    let mut events = Events::default();
    run_turn(
        &request,
        Ports {
            outbound: &mut Failing(&mut provider),
            server: &mut server,
            gate: &mut SendEveryRead,
            sink: &mut events,
        },
        &StopFlag::default(),
    );
    assert_eq!(
        events.0.last().unwrap(),
        &AgentTurnEventBody::Error {
            code: TurnErrorCode::TimedOut,
            detail: None,
        }
    );
}

#[test]
fn a_finished_answer_asks_nothing_more() {
    let ran = run(
        ProviderName::Anthropic,
        vec![anthropic(
            &json!([{"type": "text", "text": "Nothing to read."}]),
            "end_turn",
        )],
        "",
    );
    assert_eq!(ran.tool_lists.len(), 1);
    assert_eq!(ran.events.last().unwrap(), &AgentTurnEventBody::Done);
}
