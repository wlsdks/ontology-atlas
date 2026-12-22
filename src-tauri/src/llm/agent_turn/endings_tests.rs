//! How a turn ends when the model stops short: at its output limit, for a reason the turn does
//! not know, or after reads past the folder budget. Run over in-memory fakes.

use serde_json::json;

use super::ordered_json::{self, Json};
use super::protocol::{
    AgentTurnEventBody, AgentTurnRequest, GateAnswer, NoticeCode, ProviderName, TurnErrorCode,
};
use super::provider::AgentTool;
use super::rounds::{
    AGENT_TOOL_CALLS_PER_ROUND, AGENT_TURN_VAULT_CHAR_CAP, CONSTRUCTION_ROUND_CAP, Echo, Gate,
    Outbound, OutboundSend, Ports, SendFailure, Server, Sink, StopFlag, run_turn,
};
use super::tool_branches::{GateQuestion, ServerReply};
use crate::vault_agent_tools::REVISION_REPLY_CHAR_CAP;

/// Answers each send with the next scripted body, and keeps every body it was sent.
struct Provider {
    answers: Vec<String>,
    bodies: Vec<String>,
    tool_lists: Vec<bool>,
}

impl Outbound for Provider {
    fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
        self.bodies.push(send.body.to_string());
        self.tool_lists.push(send.body.contains("Reads concepts."));
        assert!(!self.answers.is_empty(), "a send past the script");
        Ok(Echo {
            status: 200,
            body: self.answers.remove(0),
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

    fn opened_project(&self) -> Option<String> {
        None
    }
}

struct SendEveryRead;

impl Gate for SendEveryRead {
    fn ask(&mut self, _question: &GateQuestion<'_>) -> Option<GateAnswer> {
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
    run_turn_of(provider, false, answers, reply)
}

fn run_turn_of(
    provider: ProviderName,
    construction: bool,
    answers: Vec<String>,
    reply: &str,
) -> Ran {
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
    assert_eq!(
        outbound.answers.len(),
        0,
        "scripted answers never asked for"
    );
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

#[test]
fn a_build_runs_every_round_with_full_replies_before_it_closes() {
    let rounds = CONSTRUCTION_ROUND_CAP as usize;
    let mut answers: Vec<String> = (0..rounds)
        .map(|round| {
            let calls: Vec<_> = (0..AGENT_TOOL_CALLS_PER_ROUND)
                .map(|call| read_call(&format!("c{round}-{call}")))
                .collect();
            anthropic(&json!(calls), "tool_use")
        })
        .collect();
    answers.push(anthropic(
        &json!([{"type": "text", "text": "The shipping domain is still missing."}]),
        "end_turn",
    ));
    let full_reply = "a".repeat(REVISION_REPLY_CHAR_CAP);
    let ran = run_turn_of(ProviderName::Anthropic, true, answers, &full_reply);
    assert_eq!(ran.server_calls, rounds * AGENT_TOOL_CALLS_PER_ROUND);
    assert_eq!(ran.tool_lists.last(), Some(&false), "the last one closes");
    assert_eq!(ran.events.last().unwrap(), &AgentTurnEventBody::Done);
}

#[test]
fn a_closing_request_that_fails_after_the_folder_budget_shows_its_failure() {
    struct Failing<'a>(&'a mut Provider);
    impl Outbound for Failing<'_> {
        fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
            if self.0.answers.is_empty() {
                return Err(SendFailure::TimedOut);
            }
            self.0.send(send)
        }
    }

    let long_note = "a".repeat(AGENT_TURN_VAULT_CHAR_CAP + 1);
    let mut provider = Provider {
        answers: vec![anthropic(&json!([read_call("c1")]), "tool_use")],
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
