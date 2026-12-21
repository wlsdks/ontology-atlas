//! Anthropic Messages: the assistant `content` array goes back as received, or thinking blocks
//! are lost.

use super::super::ordered_json::{self, Json};
use super::{
    NormalizedResponse, NormalizedStop, NormalizedToolCall, TurnAssembly, invalid_response,
    read_answer, resent, vendor_error_message,
};
use crate::llm::agent_turn::js_text::trim;

/// Covers thinking plus the answer, so too tight a cap cuts the answer.
const MAX_TOKENS: &str = "8192";

fn map_stop(reason: Option<&Json>, has_tool_call: bool) -> NormalizedStop {
    let reason = reason.and_then(Json::as_str);
    // A call cut at the output limit may hold half its arguments: the limit wins over the call.
    if reason == Some("max_tokens") {
        return NormalizedStop::Length;
    }
    if has_tool_call {
        return NormalizedStop::Tool;
    }
    match reason {
        Some("end_turn" | "stop_sequence") => NormalizedStop::End,
        Some("tool_use") => NormalizedStop::Tool,
        Some("refusal") => NormalizedStop::Refusal,
        other => NormalizedStop::other(other),
    }
}

pub(super) fn build_body(turn: &TurnAssembly<'_>) -> String {
    let mut messages = vec![Json::object(vec![
        ("role", Json::str("user")),
        ("content", Json::String(turn.first_user_text())),
    ])];
    for exchange in turn.exchanges {
        messages.push(Json::object(vec![
            ("role", Json::str("assistant")),
            ("content", resent(&exchange.assistant)),
        ]));
        let mut blocks: Vec<Json> = exchange
            .tool_results
            .iter()
            .map(|result| {
                let mut block = vec![
                    ("type", Json::str("tool_result")),
                    ("tool_use_id", Json::str(&result.id)),
                    ("content", Json::str(&result.content)),
                ];
                if result.is_error {
                    block.push(("is_error", Json::Bool(true)));
                }
                Json::object(block)
            })
            .collect();
        // A retry's correction follows the results in the same user turn, as text.
        if let Some(retry) = &exchange.retry {
            blocks.push(Json::object(vec![
                ("type", Json::str("text")),
                ("text", Json::str(&retry.instruction)),
            ]));
        }
        messages.push(Json::object(vec![
            ("role", Json::str("user")),
            ("content", Json::Array(blocks)),
        ]));
    }
    let tools = turn
        .tools
        .iter()
        .map(|tool| {
            Json::object(vec![
                ("name", Json::str(&tool.name)),
                ("description", Json::str(&tool.description)),
                ("input_schema", tool.parameters.clone()),
            ])
        })
        .collect();
    ordered_json::to_text(&Json::object(vec![
        ("model", Json::str(turn.model)),
        ("max_tokens", Json::Number(MAX_TOKENS.to_string())),
        ("system", Json::str(turn.system)),
        ("tools", Json::Array(tools)),
        ("messages", Json::Array(messages)),
    ]))
}

fn block_is_valid(block: &Json) -> bool {
    if !block.is_object() {
        return false;
    }
    match block.get("type") {
        Some(Json::String(kind)) => match kind.as_str() {
            "text" => matches!(block.get("text"), Some(Json::String(_))),
            "tool_use" => block
                .get("name")
                .and_then(Json::as_str)
                .is_some_and(|name| !trim(name).is_empty()),
            _ => true,
        },
        _ => false,
    }
}

pub(super) fn parse_response(body: &str) -> NormalizedResponse {
    let Some(answer) = read_answer(body) else {
        return invalid_response("$");
    };
    if let Some(message) = vendor_error_message(&answer.read) {
        return NormalizedResponse {
            text: String::new(),
            tool_calls: Vec::new(),
            stop: NormalizedStop::Error,
            raw: Json::Array(Vec::new()),
            error_message: Some(message),
        };
    }
    let Some(blocks) = answer.read.get("content").and_then(Json::as_array) else {
        return invalid_response("$.content");
    };
    if !blocks.iter().all(block_is_valid) {
        return invalid_response("$.content");
    }
    let text = blocks
        .iter()
        .filter(|block| block.get("type").and_then(Json::as_str) == Some("text"))
        .filter_map(|block| block.get("text").and_then(Json::as_str))
        .collect::<Vec<_>>()
        .join("\n");
    let tool_calls: Vec<NormalizedToolCall> = blocks
        .iter()
        .filter(|block| {
            block.get("type").and_then(Json::as_str) == Some("tool_use")
                && block.get("name").and_then(Json::as_str).is_some()
        })
        .enumerate()
        .map(|(index, block)| NormalizedToolCall {
            // A missing id is synthesized so the result has somewhere to go.
            id: match block.get("id").and_then(Json::as_str) {
                Some(id) if !id.is_empty() => id.to_string(),
                _ => format!("a{index}"),
            },
            name: block
                .get("name")
                .and_then(Json::as_str)
                .unwrap_or_default()
                .to_string(),
            // Anthropic sends an object, so there is no parse failure to report.
            args: match block.get("input") {
                None | Some(Json::Null) => Json::Object(Vec::new()),
                Some(input) => input.clone(),
            },
            args_invalid: false,
        })
        .collect();
    let stop = map_stop(answer.read.get("stop_reason"), !tool_calls.is_empty());
    NormalizedResponse {
        text,
        tool_calls,
        stop,
        raw: answer.raw.get("content").cloned().unwrap_or(Json::Null),
        error_message: None,
    }
}
