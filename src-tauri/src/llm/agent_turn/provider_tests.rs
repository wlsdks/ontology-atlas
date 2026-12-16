//! `bodies.json` byte for byte and `responses.json` value for value, over the app's real tool
//! catalog (`vault_agent_tools::allowed_tools`) with each description departure given back.

use super::golden_tests::{
    as_recorded, assert_all, assert_case, cases, departures, golden, text, Departures,
};
use super::ordered_json::{self, Json};
use super::provider::{
    resent, Adapter, AgentTool, NormalizedResponse, Retry, Review, ToolResultPayload, TurnAssembly,
    WireExchange,
};

pub(super) fn catalog() -> Vec<AgentTool> {
    let described = departures().descriptions;
    crate::vault_agent_tools::allowed_tools()
        .iter()
        .map(|tool| {
            as_recorded(AgentTool::from_catalog(tool), &described)
                .unwrap_or_else(|error| panic!("{error}"))
        })
        .collect()
}

pub(super) fn adapter_named(name: &str) -> Adapter {
    match name {
        "anthropic" => Adapter::Anthropic,
        "openai" => Adapter::Openai,
        "gemini" => Adapter::Gemini,
        "local" | "local-review" => Adapter::Local,
        "local-construction" => Adapter::LocalConstruction,
        other => panic!("no adapter {other}"),
    }
}

pub(super) fn tool_results(value: Option<&Json>) -> Vec<ToolResultPayload> {
    value
        .and_then(Json::as_array)
        .unwrap_or_default()
        .iter()
        .map(|result| ToolResultPayload {
            id: text(result, "id"),
            name: text(result, "name"),
            content: text(result, "content"),
            is_error: matches!(result.get("isError"), Some(Json::Bool(true))),
        })
        .collect()
}

/// A recorded exchange names the provider answer whose parsed assistant turn it resends.
fn exchanges(adapter: Adapter, case: &Json) -> Vec<WireExchange> {
    case.get("exchanges")
        .and_then(Json::as_array)
        .unwrap_or_default()
        .iter()
        .map(|exchange| WireExchange {
            assistant: adapter.parse_response(&text(exchange, "answer")).raw,
            tool_results: tool_results(exchange.get("toolResults")),
            retry: exchange.get("retry").map(|retry| Retry {
                expected_tool: text(retry, "expectedTool"),
                instruction: text(retry, "instruction"),
            }),
        })
        .collect()
}

fn system(file: &Json, case: &Json) -> String {
    let name = text(case, "system");
    file.get("inputs")
        .and_then(|inputs| inputs.get("systems"))
        .and_then(|systems| systems.get(&name))
        .and_then(Json::as_str)
        .expect("the recorded system prompt")
        .to_string()
}

#[test]
fn the_catalog_is_the_recorded_tool_list_in_its_order() {
    let file = golden("bodies.json");
    let recorded = file
        .get("inputs")
        .and_then(|inputs| inputs.get("toolOrder"))
        .cloned()
        .unwrap();
    let now = Json::Array(catalog().iter().map(|tool| Json::str(&tool.name)).collect());
    assert_eq!(now, recorded);
}

/// The goldens sorted every schema's keys because `serde_json` here runs without
/// `preserve_order`; a dependency that switched it on would reorder every body sent.
#[test]
fn the_app_serializes_tool_schemas_with_sorted_keys() {
    let tool = crate::vault_agent_tools::allowed_tools()
        .iter()
        .find(|tool| tool.name == "get_concepts")
        .unwrap();
    let serialized = serde_json::to_string(tool).unwrap();
    let reread = ordered_json::parse(&serialized).unwrap();
    fn sorted(value: &Json) -> bool {
        match value {
            Json::Object(entries) => {
                entries.windows(2).all(|pair| pair[0].0 < pair[1].0)
                    && entries.iter().all(|(_, item)| sorted(item))
            }
            Json::Array(items) => items.iter().all(sorted),
            _ => true,
        }
    }
    let schema = reread.get("inputSchema").unwrap();
    assert!(sorted(schema), "{serialized}");
    let keys: Vec<&str> = schema
        .entries()
        .unwrap()
        .iter()
        .map(|(key, _)| key.as_str())
        .collect();
    assert_eq!(
        keys,
        ["additionalProperties", "properties", "type"],
        "{serialized}"
    );
}

/// The body `tools` give for one recorded case, held to the golden.
fn body_matches(
    all: &Departures,
    file: &Json,
    case: &Json,
    tools: &[AgentTool],
) -> Result<(), String> {
    let adapter = adapter_named(&text(case, "adapter"));
    let exchanges = exchanges(adapter, case);
    let system = system(file, case);
    let model = text(case, "model");
    let user_text = text(case, "userText");
    let block = text(case, "screenContextBlock");
    let turn = TurnAssembly {
        model: &model,
        system: &system,
        user_text: &user_text,
        screen_context_block: &block,
        exchanges: &exchanges,
        tools: if text(case, "tools") == "all" {
            tools
        } else {
            &[]
        },
    };
    let body = adapter.build_body(&turn);
    assert_case(all, "bodies.json", case, vec![("body", Json::String(body))])
}

#[test]
fn every_recorded_body_is_equal_byte_for_byte() {
    let all = departures();
    let file = golden("bodies.json");
    let tools = catalog();
    let cases = cases(&file);
    let results: Vec<_> = cases
        .iter()
        .map(|case| body_matches(&all, &file, case, &tools))
        .collect();
    assert_eq!(cases.len(), 39);
    assert_all(results, cases.len());
}

/// A description departure gives back only the text it states: the surface's own text, or one
/// byte more beside it, still differs from the recording.
#[test]
fn a_body_differing_beyond_a_description_departure_still_differs() {
    let all = departures();
    let file = golden("bodies.json");
    let case = cases(&file)
        .into_iter()
        .find(|case| text(case, "tools") == "all")
        .unwrap();
    let given_back = catalog();
    assert_eq!(body_matches(&all, &file, &case, &given_back), Ok(()));
    let surface: Vec<AgentTool> = crate::vault_agent_tools::allowed_tools()
        .iter()
        .map(AgentTool::from_catalog)
        .collect();
    if !all.descriptions.is_empty() {
        assert!(body_matches(&all, &file, &case, &surface).is_err());
    }
    let mut one_byte_more = given_back;
    one_byte_more[0].description.push('.');
    assert!(body_matches(&all, &file, &case, &one_byte_more).is_err());
}

fn parsed_value(parsed: &NormalizedResponse) -> Json {
    let calls = parsed
        .tool_calls
        .iter()
        .map(|call| {
            Json::object(vec![
                ("id", Json::str(&call.id)),
                ("name", Json::str(&call.name)),
                ("args", call.args.clone()),
                ("argsInvalid", Json::Bool(call.args_invalid)),
            ])
        })
        .collect();
    let mut entries = vec![
        ("text", Json::str(&parsed.text)),
        ("toolCalls", Json::Array(calls)),
        ("stop", Json::str(parsed.stop.name())),
        // The golden holds what `JSON.parse` made of the answer.
        ("raw", ordered_json::js_normalized(&parsed.raw)),
    ];
    if let Some(message) = &parsed.error_message {
        entries.push(("errorMessage", Json::str(message)));
    }
    Json::object(entries)
}

fn verdict_value(review: &Review) -> Json {
    match review {
        Review::Accept => Json::object(vec![("action", Json::str("accept"))]),
        Review::Retry {
            expected_tool,
            message,
        } => Json::object(vec![
            ("action", Json::str("retry")),
            ("expectedTool", Json::str(expected_tool)),
            ("message", Json::str(message)),
        ]),
        Review::Fail {
            expected_tool,
            message,
        } => Json::object(vec![
            ("action", Json::str("fail")),
            ("expectedTool", Json::str(expected_tool)),
            ("message", Json::str(message)),
        ]),
    }
}

#[test]
fn every_recorded_answer_reads_and_resends_as_recorded() {
    let all = departures();
    let file = golden("responses.json");
    let tools = catalog();
    let system = golden("bodies.json")
        .get("inputs")
        .and_then(|inputs| inputs.get("systems"))
        .and_then(|systems| systems.get("panel"))
        .and_then(Json::as_str)
        .unwrap()
        .to_string();
    let cases = cases(&file);
    let mut reviews = 0;
    let results: Vec<_> = cases
        .iter()
        .map(|case| {
            let owner = text(case, "adapter");
            let adapter = adapter_named(&owner);
            if owner == "local-review" {
                reviews += 1;
                let exchanges = exchanges(adapter, case);
                let user_text = text(case, "userText");
                let block = text(case, "screenContextBlock");
                let turn = TurnAssembly {
                    model: "qwen3:8b",
                    system: &system,
                    user_text: &user_text,
                    screen_context_block: &block,
                    exchanges: &exchanges,
                    tools: &tools,
                };
                let parsed = adapter.parse_response(&text(case, "response"));
                let verdict = verdict_value(&adapter.review(&turn, &parsed));
                return assert_case(&all, "responses.json", case, vec![("verdict", verdict)]);
            }
            let parsed = adapter.parse_response(&text(case, "body"));
            let resent = ordered_json::to_text(&resent(&parsed.raw));
            assert_case(
                &all,
                "responses.json",
                case,
                vec![
                    ("parsed", parsed_value(&parsed)),
                    ("resentAssistant", Json::String(resent)),
                ],
            )
        })
        .collect();
    assert_eq!(cases.len(), 82);
    assert_eq!(reviews, 29);
    assert_all(results, cases.len());
}
