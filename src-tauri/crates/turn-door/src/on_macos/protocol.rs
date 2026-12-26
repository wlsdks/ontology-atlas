//! The part of MCP a server of tools speaks over lines of JSON.

use serde_json::{Value, json};

use crate::{ToolAnswer, ToolCall, ToolSpec};

/// The newest first.
const VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const NOT_JSON: i64 = -32700;
const NOT_A_REQUEST: i64 = -32600;
const NO_SUCH_METHOD: i64 = -32601;
const WRONG_PARAMS: i64 = -32602;

/// What a line of the agent asks for.
#[derive(Debug, PartialEq)]
pub(crate) enum Asked {
    /// Answered from the line alone.
    Now(Value),
    Tools(Value),
    Call(Value, Called),
    GiveUp(Value),
    Nothing,
}

/// A call, and the number the agent asked the person of it by. Seen of Claude Code under
/// `claude-agent-acp` 0.119.2; without one, no allow fits the call.
#[derive(Debug, PartialEq)]
pub(crate) struct Called {
    pub(crate) call: ToolCall,
    pub(crate) id: Option<String>,
}

impl Asked {
    pub(crate) fn read(line: &[u8]) -> Self {
        let Ok(message) = serde_json::from_slice::<Value>(line) else {
            return Self::Now(failed(&Value::Null, NOT_JSON, "not a line of JSON"));
        };
        let method = message.get("method").and_then(Value::as_str);
        let params = message.get("params");
        let Some(id) = message
            .get("id")
            .filter(|id| id.is_string() || id.is_number())
        else {
            let given_up = (method == Some("notifications/cancelled"))
                .then(|| params?.get("requestId").cloned());
            return given_up.flatten().map_or(Self::Nothing, Self::GiveUp);
        };
        let id = id.clone();
        match method {
            Some("initialize") => Self::Now(succeeded(&id, &introduction(params))),
            Some("ping") => Self::Now(succeeded(&id, &json!({}))),
            Some("tools/list") => Self::Tools(id),
            Some("tools/call") => match params.and_then(call_of) {
                Some(call) => Self::Call(id, call),
                None => Self::Now(failed(&id, WRONG_PARAMS, "the call names no tool")),
            },
            Some(_) => Self::Now(failed(&id, NO_SUCH_METHOD, "this server has only tools")),
            None => Self::Nothing,
        }
    }
}

fn introduction(params: Option<&Value>) -> Value {
    let asked = params
        .and_then(|params| params.get("protocolVersion"))
        .and_then(Value::as_str);
    let version = VERSIONS
        .into_iter()
        .find(|version| Some(*version) == asked)
        .unwrap_or(VERSIONS[0]);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": {} },
        "serverInfo": { "name": "ontology-atlas", "version": env!("CARGO_PKG_VERSION") },
    })
}

fn call_of(params: &Value) -> Option<Called> {
    let call = ToolCall {
        name: params.get("name")?.as_str()?.to_owned(),
        arguments: params
            .get("arguments")
            .cloned()
            .unwrap_or_else(|| json!({})),
    };
    let id = params
        .pointer("/_meta/claudecode~1toolUseId")
        .and_then(Value::as_str);
    Some(Called {
        call,
        id: id.map(str::to_owned),
    })
}

pub(crate) fn listed(id: &Value, tools: Vec<ToolSpec>) -> Value {
    let tools: Vec<_> = tools
        .into_iter()
        .map(|tool| {
            json!({
                "name": tool.name,
                "description": tool.description,
                "inputSchema": tool.input_schema,
            })
        })
        .collect();
    succeeded(id, &json!({ "tools": tools }))
}

pub(crate) fn answered(id: &Value, answer: &ToolAnswer) -> Value {
    let content = json!([{ "type": "text", "text": answer.text }]);
    succeeded(
        id,
        &json!({ "content": content, "isError": answer.is_error }),
    )
}

pub(crate) fn refused(id: &Value, why: &str) -> Value {
    failed(id, NOT_A_REQUEST, why)
}

fn succeeded(id: &Value, result: &Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn failed(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(message: &Value) -> Asked {
        Asked::read(message.to_string().as_bytes())
    }

    fn now(message: &Value) -> Value {
        match read(message) {
            Asked::Now(answer) => answer,
            other => panic!("not answered at once: {other:?}"),
        }
    }

    #[test]
    fn the_version_the_agent_speaks_is_kept_when_it_is_known() {
        let version = |asked: &str| {
            let params = json!({ "protocolVersion": asked });
            let answer = now(&json!({ "id": 0, "method": "initialize", "params": params }));
            answer["result"]["protocolVersion"]
                .as_str()
                .unwrap()
                .to_owned()
        };
        assert_eq!(version("2025-06-18"), "2025-06-18");
        assert_eq!(version("2099-01-01"), "2025-11-25");
    }

    #[test]
    fn a_line_that_asks_for_nothing_known_is_answered_or_passed_over() {
        let code = |message: &Value| now(message)["error"]["code"].clone();
        assert_eq!(code(&json!({ "id": 1, "method": "prompts/list" })), -32601);
        assert_eq!(code(&json!({ "id": 1, "method": "tools/call" })), -32602);
        let Asked::Now(answer) = Asked::read(b"{") else {
            panic!("a broken line is answered");
        };
        assert_eq!(answer["error"]["code"], -32700);
        assert_eq!(
            read(&json!({ "method": "notifications/initialized" })),
            Asked::Nothing
        );
        assert_eq!(read(&json!({ "id": 1, "result": {} })), Asked::Nothing);
        let given_up = json!({ "method": "notifications/cancelled", "params": { "requestId": 7 } });
        assert_eq!(read(&given_up), Asked::GiveUp(json!(7)));
    }
}
