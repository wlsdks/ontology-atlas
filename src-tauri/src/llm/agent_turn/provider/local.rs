//! A model on the person's computer, by address, in the OpenAI grammar. Small models ignore
//! prompt-only limits, so a required read pins one tool, and an answer that is uncited, in the
//! wrong language or against the verified census is retried once, then refused. The patterns are
//! scans over the text, each linear in its length times the window it allows.

use super::super::ordered_json::{self, Json};
use super::super::tool_branches::read_tool_json;
use super::openai::{self, user_message};
use super::{AgentTool, NormalizedResponse, Review, TurnAssembly, WireExchange};
use crate::llm::agent_turn::js_text::{is_line_break, is_space};

/// Read rounds after which the local model must answer from what it read.
const LOCAL_TOOL_ROUND_CAP: usize = 3;
/// Slugs of a structure audit's listing that the detail read must name.
const AUDIT_CANDIDATES: usize = 8;
const LIST_TOOL: &str = "list_concepts";
const DETAIL_TOOL: &str = "get_concepts";

const SYNTHESIS_INSTRUCTION: &str = "Tool access is closed. Answer the original question now, in the same language as the person, from only the evidence you verified. Cite exact slugs you read and mark every uninspected area incomplete. For a structure audit, a census, list, child count, fan-out number, or mix of kinds only selects suspects; none proves a defect, a preferred node count, or a bridge. Never invent or recommend a numeric node target. Recommend a bridge only when the bodies and resolved neighbors you read establish at least three exact sibling slugs that share one behavior, and state that behavior in one sentence. Absence of that evidence proves neither that a bridge is needed nor that it is unnecessary; say only that the verified scope does not establish one. Do not describe another plan or tool call.";

fn results(exchanges: &[WireExchange]) -> impl Iterator<Item = &super::ToolResultPayload> {
    exchanges.iter().flat_map(|exchange| &exchange.tool_results)
}

/// `value && typeof value === 'object' ? value : {}`, then one property.
fn field<'a>(value: &'a Json, key: &str) -> Option<&'a Json> {
    value.get(key)
}

fn slug_receipt(slugs: &[String]) -> String {
    slugs
        .iter()
        .map(|slug| format!("[[{slug}]]"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The slugs `get_concepts` delivered, in first-seen order. A reply cut at the app's limit is not
/// JSON and is skipped, so one broken exchange does not block the rest.
fn verified_detail_slugs(exchanges: &[WireExchange]) -> Vec<String> {
    let mut slugs: Vec<String> = Vec::new();
    for result in results(exchanges) {
        if result.is_error || result.name != DETAIL_TOOL {
            continue;
        }
        let payload = read_tool_json(&result.content).unwrap_or(Json::Null);
        let Some(concepts) = field(&payload, "concepts").and_then(Json::as_array) else {
            continue;
        };
        for row in concepts {
            let refused = |key: &str| matches!(field(row, key), Some(Json::Bool(false)));
            if refused("ok") || refused("found") {
                continue;
            }
            if let Some(slug) = field(row, "slug").and_then(Json::as_str)
                && !slugs.iter().any(|kept| kept == slug)
            {
                slugs.push(slug.to_string());
            }
        }
    }
    slugs
}

fn synthesis_instruction(exchanges: &[WireExchange]) -> String {
    if has_verified_empty_census(exchanges) {
        return format!(
            "{SYNTHESIS_INSTRUCTION} The successful census contains zero documented or referenced concepts. A local model does not build a first map in this conversation. Explain that limit and suggest a coding-agent session or a key for a named model service. Do not claim you inspected code or constructed nodes."
        );
    }
    let slugs = verified_detail_slugs(exchanges);
    if slugs.is_empty() {
        return SYNTHESIS_INSTRUCTION.to_string();
    }
    let sibling_boundary = if slugs.len() < 3 {
        " Fewer than three concept evidence rows survived the evidence cap, so do not say a bridge is needed or unnecessary; say only that the verified scope does not establish one."
    } else {
        ""
    };
    format!(
        "{SYNTHESIS_INSTRUCTION} Only these concept evidence rows were delivered: {}. They were found; do not say they were missing. Treat every bodyInfo, neighborsInfo, and frontmatterInfo truncation marker as an evidence boundary; never infer omitted content. Cite at least one of these exact slugs in the answer.{sibling_boundary}",
        slug_receipt(&slugs)
    )
}

fn has_verified_citation(text: &str, slugs: &[String]) -> bool {
    let mut from = 0;
    while let Some(offset) = text.get(from..).and_then(|rest| rest.find("[[")) {
        let inner_start = from + offset + 2;
        let inner = text.get(inner_start..).unwrap_or_default();
        let length = inner.find([']', '\n']).unwrap_or(inner.len());
        if length > 0
            && inner
                .get(length..)
                .is_some_and(|rest| rest.starts_with("]]"))
        {
            let name = inner.get(..length).unwrap_or_default();
            if slugs.iter().any(|slug| slug == name) {
                return true;
            }
            from = inner_start + length + 2;
        } else {
            from += offset + 1;
        }
    }
    false
}

fn has_hangul_syllable(text: &str) -> bool {
    text.chars().any(|c| ('\u{ac00}'..='\u{d7a3}').contains(&c))
}

fn missed_korean_response(user_text: &str, response_text: &str) -> bool {
    has_hangul_syllable(user_text) && !has_hangul_syllable(response_text)
}

/// The words that make a question a structure audit, matched as substrings without regard to
/// ASCII case.
const STRUCTURE_AUDIT_WORDS: [&str; 14] = [
    "ontology",
    "structure",
    "fanout",
    "fan out",
    "fan-out",
    "bridge",
    "duplicate",
    "온톨로지",
    "구조",
    "팬아웃",
    "팬 아웃",
    "팬-아웃",
    "브릿지",
    "중복",
];

fn is_structure_audit(user_text: &str) -> bool {
    let lower = user_text.to_ascii_lowercase();
    STRUCTURE_AUDIT_WORDS
        .iter()
        .any(|word| lower.contains(word))
}

/// The `get_concepts` candidates the latest successful `list_concepts` listed.
fn listed_candidate_slugs(exchanges: &[WireExchange]) -> Vec<String> {
    for exchange in exchanges.iter().rev() {
        let Some(result) = exchange
            .tool_results
            .iter()
            .find(|result| result.name == LIST_TOOL && !result.is_error)
        else {
            continue;
        };
        let payload = read_tool_json(&result.content).unwrap_or(Json::Null);
        return field(&payload, "nodes")
            .and_then(Json::as_array)
            .unwrap_or_default()
            .iter()
            .filter_map(|row| {
                field(row, "slug")
                    .and_then(Json::as_str)
                    .map(str::to_string)
            })
            .collect();
    }
    Vec::new()
}

fn audit_candidates(exchanges: &[WireExchange]) -> Vec<String> {
    let mut candidates = listed_candidate_slugs(exchanges);
    candidates.truncate(AUDIT_CANDIDATES);
    candidates
}

/// `missed`: the round before was already told to make this read and did not, so the sentence
/// says so; a first request only asks.
fn required_read_instruction(turn: &TurnAssembly<'_>, tool_name: &str, missed: bool) -> String {
    if !is_structure_audit(turn.user_text) && missed {
        return format!(
            "The required evidence read did not happen. Call {tool_name} now. Do not answer or describe a plan."
        );
    }
    if !is_structure_audit(turn.user_text) {
        return format!("Call {tool_name} now. Do not answer or describe a plan.");
    }
    if tool_name == LIST_TOOL {
        return "Call list_concepts now with kind \"domain\", summary true, and limit 12. A project row alone cannot support a whole-map structure audit. Do not answer.".to_string();
    }
    if tool_name == DETAIL_TOOL {
        let candidates = audit_candidates(turn.exchanges);
        let exact = if candidates.is_empty() {
            "the exact slugs from the preceding list".to_string()
        } else {
            candidates.join(", ")
        };
        return format!(
            "Call get_concepts now with body \"full\" and these candidate slugs: {exact}. Use every listed candidate when there are eight or fewer. Do not answer."
        );
    }
    format!("Call {tool_name} now. Do not answer or describe a plan.")
}

fn required_read_argument_issue(
    turn: &TurnAssembly<'_>,
    tool_name: &str,
    args: &Json,
) -> Option<String> {
    if !is_structure_audit(turn.user_text) {
        return None;
    }
    if tool_name == LIST_TOOL {
        let right = field(args, "kind").and_then(Json::as_str) == Some("domain")
            && matches!(field(args, "summary"), Some(Json::Bool(true)))
            && field(args, "limit").is_some_and(|limit| limit.is_number(12.0));
        return (!right).then(|| required_read_instruction(turn, tool_name, true));
    }
    if tool_name != DETAIL_TOOL {
        return None;
    }
    let candidates = audit_candidates(turn.exchanges);
    let selected: Vec<&str> = field(args, "slugs")
        .and_then(Json::as_array)
        .unwrap_or_default()
        .iter()
        .filter_map(Json::as_str)
        .collect();
    let includes_expected = if candidates.is_empty() {
        !selected.is_empty()
    } else {
        candidates
            .iter()
            .all(|slug| selected.contains(&slug.as_str()))
    };
    let right = field(args, "body").and_then(Json::as_str) == Some("full")
        && selected.len() == candidates.len()
        && includes_expected;
    (!right).then(|| required_read_instruction(turn, tool_name, true))
}

/// The census every `list_concepts` reply carries: the whole folder, whatever the filter.
fn census_of(content: &str) -> Option<Json> {
    let payload = read_tool_json(content)?;
    field(&payload, "census")
        .filter(|census| census.is_object())
        .cloned()
}

/// `Object.entries(census.byKind)` with only numbers kept.
fn kind_census(exchanges: &[WireExchange]) -> Vec<(String, Json)> {
    for exchange in exchanges {
        let Some(result) = exchange
            .tool_results
            .iter()
            .find(|result| result.name == LIST_TOOL && !result.is_error)
        else {
            continue;
        };
        let Some(census) = census_of(&result.content) else {
            continue;
        };
        let by_kind = field(&census, "byKind").cloned().unwrap_or(Json::Null);
        let entries: Vec<(String, Json)> = match by_kind {
            Json::Object(entries) => entries,
            Json::Array(items) => items
                .into_iter()
                .enumerate()
                .map(|(index, item)| (index.to_string(), item))
                .collect(),
            _ => Vec::new(),
        };
        return entries
            .into_iter()
            .filter(|(_, count)| matches!(count, Json::Number(_)))
            .collect();
    }
    Vec::new()
}

fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// Whether `needle` (lowercase) starts at `at`, ASCII letters compared without case.
fn starts_at(hay: &[u16], at: usize, needle: &[u16]) -> bool {
    hay.get(at..at + needle.len()).is_some_and(|slice| {
        slice.iter().zip(needle).all(|(unit, wanted)| {
            let lowered = if (u16::from(b'A')..=u16::from(b'Z')).contains(unit) {
                unit + 32
            } else {
                *unit
            };
            lowered == *wanted
        })
    })
}

fn is_word_unit(unit: u16) -> bool {
    u8::try_from(unit).is_ok_and(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

fn is_space_unit(unit: u16) -> bool {
    char::from_u32(u32::from(unit)).is_some_and(is_space)
}

/// `(?:term)(?:.{0,window})(?:end)` without regard to ASCII case, `.` being one UTF-16 unit that
/// is not a line break.
fn term_then_end(hay: &[u16], terms: &[&str], window: usize, ends: &[&str]) -> bool {
    let terms: Vec<Vec<u16>> = terms.iter().map(|term| units(term)).collect();
    let ends: Vec<Vec<u16>> = ends.iter().map(|end| units(end)).collect();
    (0..hay.len()).any(|at| {
        terms.iter().any(|term| {
            if !starts_at(hay, at, term) {
                return false;
            }
            let start = at + term.len();
            let mut gap = start;
            loop {
                if ends.iter().any(|end| starts_at(hay, gap, end)) {
                    return true;
                }
                match hay.get(gap) {
                    Some(unit) if gap - start < window && !is_line_break(*unit) => gap += 1,
                    _ => return false,
                }
            }
        })
    })
}

/// `\bno\s+(?:term)` without regard to ASCII case.
fn no_then_term(hay: &[u16], terms: &[&str]) -> bool {
    let terms: Vec<Vec<u16>> = terms.iter().map(|term| units(term)).collect();
    let no = units("no");
    (0..hay.len()).any(|at| {
        let boundary = at == 0 || hay.get(at - 1).is_some_and(|unit| !is_word_unit(*unit));
        if !boundary || !starts_at(hay, at, &no) {
            return false;
        }
        let mut gap = at + 2;
        while hay.get(gap).is_some_and(|unit| is_space_unit(*unit)) {
            gap += 1;
        }
        gap > at + 2 && terms.iter().any(|term| starts_at(hay, gap, term))
    })
}

const CAPABILITY_TERMS: [&str; 3] = ["capability", "capabilities", "역량"];
const ELEMENT_TERMS: [&str; 3] = ["element", "elements", "요소"];
const DENIAL_ENDS: [&str; 5] = ["없", "정의되지", "존재하지", "not defined", "none"];

fn denies_existing_kind(hay: &[u16], kind: &str) -> bool {
    let terms: &[&str] = if kind == "capability" {
        &CAPABILITY_TERMS
    } else {
        &ELEMENT_TERMS
    };
    no_then_term(hay, terms) || term_then_end(hay, terms, 60, &DENIAL_ENDS)
}

fn overstates_bridge(hay: &[u16]) -> bool {
    term_then_end(
        hay,
        &["bridge", "브릿지"],
        80,
        &["not needed", "unnecessary", "필요하지 않", "불필요"],
    )
}

fn evidence_consistency_issue(
    turn: &TurnAssembly<'_>,
    response_text: &str,
    detail_slugs: &[String],
) -> Option<String> {
    let census = kind_census(turn.exchanges);
    let hay = units(response_text);
    let contradicts = ["capability", "element"].iter().any(|kind| {
        let count = census
            .iter()
            .find(|(name, _)| name == kind)
            .and_then(|(_, count)| count.as_f64())
            .unwrap_or(0.0);
        count > 0.0 && denies_existing_kind(&hay, kind)
    });
    let overstates = detail_slugs.len() < 3 && overstates_bridge(&hay);
    if !contradicts && !overstates {
        return None;
    }
    let counts = census
        .iter()
        .map(|(kind, count)| format!("{kind}={}", ordered_json::to_text(count)))
        .collect::<Vec<_>>()
        .join(", ");
    let receipt = slug_receipt(detail_slugs);
    let narrow = if detail_slugs.len() < 3 {
        "With fewer than three evidence rows, say only that the verified scope does not establish whether a bridge is needed."
    } else {
        ""
    };
    Some(format!(
        "Answer again in the original question's language and correct every evidence conflict. The verified census is {}; do not claim a positive kind count is absent. The delivered concept receipt is {}. {narrow} Cite an exact receipt slug and do not call a tool.",
        if counts.is_empty() {
            "unavailable"
        } else {
            &counts
        },
        if receipt.is_empty() {
            "empty"
        } else {
            &receipt
        },
    ))
}

/// `/\nlooking_at:\s+[^\s(]+/`: the screen names a concept.
fn has_focused_concept(screen_context_block: &str) -> bool {
    let marker = "\nlooking_at:";
    screen_context_block.match_indices(marker).any(|(at, _)| {
        let rest = screen_context_block
            .get(at + marker.len()..)
            .unwrap_or_default();
        let after = rest.trim_start_matches(is_space);
        after.len() < rest.len() && after.chars().next().is_some_and(|c| c != '(')
    })
}

fn first_read_tool(screen_context_block: &str) -> &'static str {
    if has_focused_concept(screen_context_block) {
        DETAIL_TOOL
    } else {
        LIST_TOOL
    }
}

fn completed_read_rounds(exchanges: &[WireExchange]) -> usize {
    exchanges
        .iter()
        .filter(|exchange| exchange.tool_results.iter().any(|result| !result.is_error))
        .count()
}

fn has_verified_empty_census(exchanges: &[WireExchange]) -> bool {
    let Some(result) = results(exchanges)
        .filter(|result| result.name == LIST_TOOL)
        .last()
    else {
        return false;
    };
    if result.is_error {
        return false;
    }
    let Some(census) = census_of(&result.content) else {
        return false;
    };
    let zero = |key: &str| field(&census, key).is_some_and(|value| value.is_number(0.0));
    let by_kind = field(&census, "byKind");
    zero("total")
        && zero("referencedOnlyTotal")
        && by_kind.is_some_and(|by_kind| {
            by_kind
                .entries()
                .is_some_and(|entries| entries.iter().all(|(_, count)| count.is_number(0.0)))
        })
}

fn forced_read_tool(turn: &TurnAssembly<'_>) -> Option<&'static str> {
    if has_verified_empty_census(turn.exchanges) {
        return None;
    }
    let completed = completed_read_rounds(turn.exchanges);
    if completed == 0 {
        return Some(first_read_tool(turn.screen_context_block));
    }
    if has_focused_concept(turn.screen_context_block) {
        return None;
    }
    (completed == 1).then_some(DETAIL_TOOL)
}

/// The last round was already required to make this read, and it is still owed.
fn read_was_missed(turn: &TurnAssembly<'_>, tool_name: &str) -> bool {
    turn.exchanges.split_last().is_some_and(|(_, before)| {
        forced_read_tool(&TurnAssembly {
            exchanges: before,
            ..*turn
        }) == Some(tool_name)
    })
}

fn push_message(body: &mut Json, message: Json) {
    if let Json::Object(entries) = body
        && let Some((_, Json::Array(messages))) =
            entries.iter_mut().find(|(key, _)| key == "messages")
    {
        messages.push(message);
    }
}

fn set_key(body: &mut Json, key: &str, value: Json) {
    *body = body.with_key(key, value);
}

fn reasoning_off(body: &mut Json) {
    set_key(body, "reasoning_effort", Json::str("none"));
}

/// A Build from code turn: the same grammar with reasoning off, and none of the read-only audit's
/// forced reads or closing synthesis, since building a map is a long run of writes.
pub(super) fn build_construction_body(turn: &TurnAssembly<'_>) -> String {
    let mut body = openai::body(turn);
    reasoning_off(&mut body);
    ordered_json::to_text(&body)
}

pub(super) fn build_body(turn: &TurnAssembly<'_>) -> String {
    let should_synthesize = turn.tools.is_empty()
        || has_verified_empty_census(turn.exchanges)
        || completed_read_rounds(turn.exchanges) >= LOCAL_TOOL_ROUND_CAP;
    let forced = if should_synthesize {
        None
    } else {
        forced_read_tool(turn)
    };
    let pinned: Vec<AgentTool>;
    let tools: &[AgentTool] = if should_synthesize {
        &[]
    } else if let Some(name) = forced {
        // Models can ignore a named tool_choice, so the offered tools narrow to that one.
        pinned = turn
            .tools
            .iter()
            .filter(|tool| tool.name == name)
            .cloned()
            .collect();
        &pinned
    } else {
        turn.tools
    };
    let mut body = openai::body(&TurnAssembly { tools, ..*turn });
    if should_synthesize {
        push_message(
            &mut body,
            user_message(&synthesis_instruction(turn.exchanges)),
        );
        reasoning_off(&mut body);
    } else if let Some(name) = forced {
        push_message(
            &mut body,
            user_message(&required_read_instruction(
                turn,
                name,
                read_was_missed(turn, name),
            )),
        );
        reasoning_off(&mut body);
        set_key(
            &mut body,
            "tool_choice",
            Json::object(vec![
                ("type", Json::str("function")),
                ("function", Json::object(vec![("name", Json::str(name))])),
            ]),
        );
    } else {
        reasoning_off(&mut body);
    }
    ordered_json::to_text(&body)
}

fn already_retried(turn: &TurnAssembly<'_>, expected: &str) -> bool {
    turn.exchanges.iter().any(|exchange| {
        exchange
            .retry
            .as_ref()
            .is_some_and(|retry| retry.expected_tool == expected)
    })
}

/// Retry once with `message`, or fail with `failure` when this check already asked once.
fn retry_once(turn: &TurnAssembly<'_>, expected: &str, message: String, failure: String) -> Review {
    if already_retried(turn, expected) {
        Review::Fail {
            expected_tool: expected.to_string(),
            message: failure,
        }
    } else {
        Review::Retry {
            expected_tool: expected.to_string(),
            message,
        }
    }
}

pub(super) fn review_response(turn: &TurnAssembly<'_>, response: &NormalizedResponse) -> Review {
    if let Some(expected) = forced_read_tool(turn) {
        let expected_call = response
            .tool_calls
            .iter()
            .find(|call| call.name == expected);
        let issue = match expected_call {
            Some(call) => required_read_argument_issue(turn, expected, &call.args),
            None => Some(required_read_instruction(turn, expected, true)),
        };
        return match issue {
            None => Review::Accept,
            Some(message) => retry_once(
                turn,
                expected,
                message,
                format!(
                    "The local model skipped or mis-scoped the required {expected} evidence read twice. The answer was not accepted."
                ),
            ),
        };
    }

    let detail_slugs = verified_detail_slugs(turn.exchanges);
    let answered_in_prose = response.tool_calls.is_empty();
    if answered_in_prose {
        if let Some(issue) = evidence_consistency_issue(turn, &response.text, &detail_slugs) {
            return retry_once(
                turn,
                "evidence-consistency",
                issue,
                "The local model contradicted verified ontology evidence twice. The answer was not accepted.".to_string(),
            );
        }
        if missed_korean_response(turn.user_text, &response.text) {
            return retry_once(
                turn,
                "response-language",
                "Answer again in Korean, the language of the original question. Preserve the verified exact [[slug]] citations. Do not call a tool.".to_string(),
                "The local model answered a Korean question without any Korean text twice. The answer was not accepted.".to_string(),
            );
        }
    }

    if !answered_in_prose
        || detail_slugs.is_empty()
        || has_verified_citation(&response.text, &detail_slugs)
    {
        return Review::Accept;
    }
    retry_once(
        turn,
        "verified-citation",
        format!("The answer did not cite a concept read in detail. Answer again from these verified reads only: {}. These concepts were found. Include at least one exact citation. Do not call a tool.", slug_receipt(&detail_slugs)),
        "The local model omitted every verified concept citation twice. The answer was not accepted.".to_string(),
    )
}
