//! Gemini: tool calls carry no id (`g{n}` is made up, results pair by name), a safety block in a
//! 200 answer is a refusal, and a schema keeps only the keys Gemini accepts.

use super::super::ordered_json::{self, Json};
use super::{
    AgentTool, NormalizedResponse, NormalizedStop, NormalizedToolCall, TurnAssembly,
    invalid_response, read_answer, resent, vendor_error_message,
};
use crate::llm::agent_turn::js_text::trim;

/// Gemini rejects the whole request on an unknown schema key, so only these survive, in this order.
const ALLOWED_SCHEMA_KEYS: [&str; 7] = [
    "type",
    "description",
    "enum",
    "properties",
    "required",
    "items",
    "maxItems",
];

fn map_stop(reason: Option<&Json>, has_tool_call: bool) -> NormalizedStop {
    let reason = reason.and_then(Json::as_str);
    // A call cut at the output limit may hold half its arguments: the limit wins over the call.
    if reason == Some("MAX_TOKENS") {
        return NormalizedStop::Length;
    }
    if has_tool_call {
        return NormalizedStop::Tool;
    }
    match reason {
        Some("STOP") => NormalizedStop::End,
        Some("SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST") => NormalizedStop::Refusal,
        other => NormalizedStop::other(other),
    }
}

/// `Object.entries` of a value: an object's entries, an array's indexes, nothing otherwise.
fn entries_of(value: &Json) -> Vec<(String, Json)> {
    match value {
        Json::Object(entries) => entries.clone(),
        Json::Array(items) => items
            .iter()
            .enumerate()
            .map(|(index, item)| (index.to_string(), item.clone()))
            .collect(),
        _ => Vec::new(),
    }
}

fn gemini_schema(schema: &Json) -> Json {
    let mut out = Vec::new();
    for key in ALLOWED_SCHEMA_KEYS {
        let Some(value) = schema.get(key) else {
            continue;
        };
        let kept = match key {
            "properties" => Json::Object(
                entries_of(value)
                    .into_iter()
                    .map(|(name, child)| (name, gemini_schema(&child)))
                    .collect(),
            ),
            "items" => gemini_schema(value),
            _ => value.clone(),
        };
        out.push((key.to_string(), kept));
    }
    Json::Object(out)
}

/// A tool with no arguments must leave out `parameters` for Gemini to accept it.
fn has_parameters(schema: &Json) -> bool {
    match schema.get("properties") {
        Some(Json::Object(entries)) => !entries.is_empty(),
        Some(Json::Array(items)) => !items.is_empty(),
        Some(Json::String(text)) => !text.is_empty(),
        _ => false,
    }
}

fn declaration(tool: &AgentTool) -> Json {
    let mut entries = vec![
        ("name", Json::str(&tool.name)),
        ("description", Json::str(&tool.description)),
    ];
    if has_parameters(&tool.parameters) {
        entries.push(("parameters", gemini_schema(&tool.parameters)));
    }
    Json::object(entries)
}

pub(super) fn build_body(turn: &TurnAssembly<'_>) -> String {
    let mut contents = vec![Json::object(vec![
        ("role", Json::str("user")),
        (
            "parts",
            Json::Array(vec![Json::object(vec![(
                "text",
                Json::String(turn.first_user_text()),
            )])]),
        ),
    ])];
    for exchange in turn.exchanges {
        contents.push(resent(&exchange.assistant));
        let mut parts: Vec<Json> = exchange
            .tool_results
            .iter()
            .map(|result| {
                // `response` must be an object; a bare string is rejected.
                let response = if result.is_error {
                    Json::object(vec![("error", Json::str(&result.content))])
                } else {
                    Json::object(vec![("result", Json::str(&result.content))])
                };
                Json::object(vec![(
                    "functionResponse",
                    Json::object(vec![
                        ("name", Json::str(&result.name)),
                        ("response", response),
                    ]),
                )])
            })
            .collect();
        // A retry's correction follows the function responses in the same user turn, as text.
        if let Some(retry) = &exchange.retry {
            parts.push(Json::object(vec![("text", Json::str(&retry.instruction))]));
        }
        contents.push(Json::object(vec![
            ("role", Json::str("user")),
            ("parts", Json::Array(parts)),
        ]));
    }
    let declarations = turn.tools.iter().map(declaration).collect();
    ordered_json::to_text(&Json::object(vec![
        (
            "systemInstruction",
            Json::object(vec![(
                "parts",
                Json::Array(vec![Json::object(vec![("text", Json::str(turn.system))])]),
            )]),
        ),
        ("contents", Json::Array(contents)),
        (
            "tools",
            Json::Array(vec![Json::object(vec![(
                "functionDeclarations",
                Json::Array(declarations),
            )])]),
        ),
    ]))
}

fn part_is_valid(part: &Json) -> bool {
    if !part.is_object() {
        return false;
    }
    let text_ok = matches!(part.get("text"), None | Some(Json::String(_)));
    let call_ok = match part.get("functionCall") {
        None => true,
        Some(call) => {
            call.is_object()
                && call
                    .get("name")
                    .and_then(Json::as_str)
                    .is_some_and(|name| !trim(name).is_empty())
        }
    };
    text_ok && call_ok
}

/// `candidate.content ?? { role: 'model', parts: [] }`.
fn content_or_default(candidate: &Json) -> Json {
    match candidate.get("content") {
        None | Some(Json::Null) => Json::object(vec![
            ("role", Json::str("model")),
            ("parts", Json::Array(Vec::new())),
        ]),
        Some(content) => content.clone(),
    }
}

fn first_candidate(value: &Json) -> Option<&Json> {
    value
        .get("candidates")
        .and_then(Json::as_array)
        .and_then(|candidates| candidates.first())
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
    let block_reason = answer
        .read
        .get("promptFeedback")
        .and_then(|feedback| feedback.get("blockReason"))
        .and_then(Json::as_str)
        .filter(|reason| !reason.is_empty());
    if let Some(reason) = block_reason {
        return NormalizedResponse {
            text: String::new(),
            tool_calls: Vec::new(),
            stop: NormalizedStop::Refusal,
            raw: Json::Null,
            error_message: Some(reason.to_string()),
        };
    }
    let Some(candidate) = first_candidate(&answer.read).filter(|candidate| candidate.is_object())
    else {
        return invalid_response("$.candidates[0]");
    };
    let content = content_or_default(candidate);
    let parts_field = content.get("parts");
    if !content.is_object()
        || !matches!(parts_field, None | Some(Json::Null) | Some(Json::Array(_)))
    {
        return invalid_response("$.candidates[0].content.parts");
    }
    let parts = parts_field.and_then(Json::as_array).unwrap_or_default();
    if !parts.iter().all(part_is_valid) {
        return invalid_response("$.candidates[0].content.parts");
    }
    let text = parts
        .iter()
        .filter_map(|part| part.get("text").and_then(Json::as_str))
        .collect::<Vec<_>>()
        .join("\n");
    let tool_calls: Vec<NormalizedToolCall> = parts
        .iter()
        .filter_map(|part| part.get("functionCall"))
        .enumerate()
        .map(|(index, call)| NormalizedToolCall {
            id: format!("g{index}"),
            name: call
                .get("name")
                .and_then(Json::as_str)
                .unwrap_or_default()
                .to_string(),
            args: match call.get("args") {
                None | Some(Json::Null) => Json::Object(Vec::new()),
                Some(args) => args.clone(),
            },
            args_invalid: false,
        })
        .collect();
    let finish_reason = candidate.get("finishReason");
    let stop = map_stop(finish_reason, !tool_calls.is_empty());
    let raw = first_candidate(&answer.raw)
        .map(content_or_default)
        .unwrap_or(Json::Null);
    let error_message = if stop == NormalizedStop::Refusal {
        finish_reason.and_then(Json::as_str).map(str::to_string)
    } else {
        None
    };
    NormalizedResponse {
        text,
        tool_calls,
        stop,
        raw,
        error_message,
    }
}
