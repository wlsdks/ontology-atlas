//! The OpenAI chat grammar, which every local runner also speaks: string `arguments` are read
//! before a call runs, and no output token cap is sent because its name differs by model.

use super::super::ordered_json::{self, Json};
use super::{
    NormalizedResponse, NormalizedStop, NormalizedToolCall, TurnAssembly, invalid_response,
    read_answer, resent, vendor_error_message,
};
use crate::llm::agent_turn::js_text::trim;

fn map_stop(reason: Option<&Json>, has_tool_call: bool) -> NormalizedStop {
    let reason = reason.and_then(Json::as_str);
    // A call cut at the output limit may hold half its arguments: the limit wins over the call.
    if reason == Some("length") {
        return NormalizedStop::Length;
    }
    if has_tool_call {
        return NormalizedStop::Tool;
    }
    match reason {
        Some("stop") => NormalizedStop::End,
        Some("tool_calls" | "function_call") => NormalizedStop::Tool,
        Some("content_filter") => NormalizedStop::Refusal,
        other => NormalizedStop::other(other),
    }
}

/// The body as a value, so the local adapter can add its own keys after these.
pub(super) fn body(turn: &TurnAssembly<'_>) -> Json {
    let mut messages = vec![
        Json::object(vec![
            ("role", Json::str("system")),
            ("content", Json::str(turn.system)),
        ]),
        Json::object(vec![
            ("role", Json::str("user")),
            ("content", Json::String(turn.first_user_text())),
        ]),
    ];
    for exchange in turn.exchanges {
        messages.push(resent(&exchange.assistant));
        for result in &exchange.tool_results {
            // This grammar has no error flag, so the model is told in words.
            let content = if result.is_error {
                format!("ERROR: {}", result.content)
            } else {
                result.content.clone()
            };
            messages.push(Json::object(vec![
                ("role", Json::str("tool")),
                ("tool_call_id", Json::str(&result.id)),
                ("content", Json::String(content)),
            ]));
        }
        if let Some(retry) = &exchange.retry {
            messages.push(user_message(&retry.instruction));
        }
    }
    let tools = turn
        .tools
        .iter()
        .map(|tool| {
            Json::object(vec![
                ("type", Json::str("function")),
                (
                    "function",
                    Json::object(vec![
                        ("name", Json::str(&tool.name)),
                        ("description", Json::str(&tool.description)),
                        ("parameters", tool.parameters.clone()),
                    ]),
                ),
            ])
        })
        .collect();
    Json::object(vec![
        ("model", Json::str(turn.model)),
        ("messages", Json::Array(messages)),
        ("tools", Json::Array(tools)),
    ])
}

pub(super) fn user_message(text: &str) -> Json {
    Json::object(vec![
        ("role", Json::str("user")),
        ("content", Json::str(text)),
    ])
}

fn call_is_valid(call: &Json) -> bool {
    call.is_object()
        && call.get("function").is_some_and(|function| {
            function.is_object()
                && function
                    .get("name")
                    .and_then(Json::as_str)
                    .is_some_and(|name| !trim(name).is_empty())
        })
}

fn is_absent(value: Option<&Json>) -> bool {
    matches!(value, None | Some(Json::Null))
}

fn normalized_call(index: usize, call: &Json) -> NormalizedToolCall {
    let function = call.get("function");
    let raw_args = function.and_then(|function| function.get("arguments"));
    let mut args = Json::Object(Vec::new());
    let mut args_invalid = !is_absent(raw_args) && !matches!(raw_args, Some(Json::String(_)));
    if let Some(Json::String(text)) = raw_args
        && !trim(text).is_empty()
    {
        match ordered_json::parse(text) {
            Some(parsed) => args = ordered_json::js_normalized(&parsed),
            None => args_invalid = true,
        }
    }
    NormalizedToolCall {
        id: match call.get("id").and_then(Json::as_str) {
            Some(id) if !id.is_empty() => id.to_string(),
            _ => format!("o{index}"),
        },
        name: function
            .and_then(|function| function.get("name"))
            .and_then(Json::as_str)
            .unwrap_or_default()
            .to_string(),
        args,
        args_invalid,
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
            raw: Json::Null,
            error_message: Some(message),
        };
    }
    let first_choice = |value: &Json| {
        value
            .get("choices")
            .and_then(Json::as_array)
            .and_then(|choices| choices.first())
            .cloned()
    };
    let choice = first_choice(&answer.read).unwrap_or(Json::Null);
    let Some(message) = choice.get("message").filter(|message| message.is_object()) else {
        return invalid_response("$.choices[0].message");
    };
    let content = message.get("content");
    if !is_absent(content) && !matches!(content, Some(Json::String(_))) {
        return invalid_response("$.choices[0].message.content");
    }
    let calls = message.get("tool_calls");
    if !is_absent(calls) && !matches!(calls, Some(Json::Array(_))) {
        return invalid_response("$.choices[0].message.tool_calls");
    }
    let text = content
        .and_then(Json::as_str)
        .unwrap_or_default()
        .to_string();
    let calls = calls.and_then(Json::as_array).unwrap_or_default();
    if !calls.iter().all(call_is_valid) {
        return invalid_response("$.choices[0].message.tool_calls");
    }
    let tool_calls: Vec<NormalizedToolCall> = calls
        .iter()
        .enumerate()
        .map(|(index, call)| normalized_call(index, call))
        .collect();
    let stop = map_stop(choice.get("finish_reason"), !tool_calls.is_empty());
    let raw = first_choice(&answer.raw)
        .and_then(|choice| choice.get("message").cloned())
        .unwrap_or(Json::Null);
    NormalizedResponse {
        text,
        tool_calls,
        stop,
        raw,
        error_message: None,
    }
}
