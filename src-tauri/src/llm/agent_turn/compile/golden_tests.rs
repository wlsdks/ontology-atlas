//! The Compile turn held to what its TypeScript recorded before it was deleted
//! (`goldens/typescript/compile-*.json` and `wiki-accumulation.json`): every tool reply, body,
//! verdict, scope and ending. Where Rust departs on purpose, the test names the case and says how.

use std::cell::Cell;
use std::collections::{HashMap, VecDeque};

use serde_json::{Value, json};

use super::super::golden_tests::{apply_departures, case_key, cases, departures, golden, text};
use super::super::ordered_json::{self, Json};
use super::super::protocol::{AgentTurnEvent, AgentTurnEventBody, NoticeCode, TurnErrorCode};
use super::super::provider::{
    Adapter, NormalizedToolCall, Retry, Review, ToolResultPayload, TurnAssembly, WireExchange,
};
use super::super::rounds::{Echo, Outbound, OutboundSend, SendFailure, Sink};
use super::super::scope::{SendScope, counted_chars};
use super::super::tool_branches::ToolExecution;
use super::model_text::{SCREEN_CONTEXT_BLOCK, TOOLS, system_prompt};
use super::proposal::{PageFields, ReadOutcome, SourceRead, build, slug_from_name};
use super::protocol::{CompileSource, CompileSourceRefusal, CompileTurnEnd, PageSnapshot};
use super::related_pages::PageIndex;
use super::review::review;
use super::source_text::{
    Measure, PARSER_FORMATS, READABLE_FORMATS, SourceFormat, decode, numbered, path_problem,
    strip_html,
};
use super::tools::{SourceFile, Surroundings, Tools, Unreadable};
use super::turn::{Spoken, run_turn};
use super::{COMPILE_PAGES_PER_TURN, COMPILE_ROUND_CAP, build_body};

const TOOLS_GOLDEN: &str = "compile-tools.json";
const TURNS_GOLDEN: &str = "compile-turns.json";
const ENDINGS_GOLDEN: &str = "compile-endings.json";

/// A recorded value as `serde_json` holds it; objects compare without their key order.
fn value(json: &Json) -> Value {
    ordered_json::to_serde(json)
}

fn at<'a>(json: &'a Json, key: &str) -> &'a Json {
    json.get(key).unwrap_or(&Json::Null)
}

fn group(file: &str, name: &str) -> Vec<Json> {
    let found: Vec<Json> = cases(&golden(file))
        .into_iter()
        .filter(|case| text(case, "group") == name)
        .collect();
    assert!(!found.is_empty(), "{file} records no {name}");
    found
}

fn texts(json: &Json) -> Vec<String> {
    json.as_array()
        .unwrap_or_default()
        .iter()
        .map(|item| item.as_str().unwrap().to_string())
        .collect()
}

fn epoch_ms(iso: &str) -> i64 {
    answer_format::iso_time::parse_iso(iso).unwrap()
}

/// What the recorded folder answers for any page.
#[derive(Clone)]
enum PageState {
    Absent,
    Unreadable,
    There(PageSnapshot),
}

impl PageState {
    fn of(json: &Json) -> PageState {
        match json {
            Json::Null => PageState::Absent,
            Json::String(_) => PageState::Unreadable,
            page => PageState::There(PageSnapshot {
                text: text(page, "text"),
                mtime: page.get("mtime").unwrap().as_f64().unwrap() as i64,
            }),
        }
    }
}

/// The recorder's scripted folder: fixed hashes, clock and receipts.
struct Scripted {
    files: HashMap<String, Option<Vec<u8>>>,
    hash: fn(&str) -> String,
    page: PageState,
    related: Option<Json>,
    index: Option<PageIndex>,
    now_ms: i64,
    receipts: usize,
}

impl Surroundings for Scripted {
    fn source(&mut self, path: &str) -> Result<SourceFile, Unreadable> {
        let bytes = self.files.get(path).cloned().flatten().ok_or(Unreadable)?;
        Ok(SourceFile {
            bytes,
            sha256: (self.hash)(path),
        })
    }

    fn page(&mut self, _slug: &str) -> Result<Option<PageSnapshot>, Unreadable> {
        match &self.page {
            PageState::Absent => Ok(None),
            PageState::Unreadable => Err(Unreadable),
            PageState::There(page) => Ok(Some(page.clone())),
        }
    }

    fn related(&mut self, path: &str, text: &str) -> Option<Json> {
        match &self.index {
            Some(index) => Some(index.search(path, text).to_json()),
            None => self.related.clone(),
        }
    }

    fn now_ms(&self) -> i64 {
        self.now_ms
    }

    fn receipt(&mut self) -> String {
        self.receipts += 1;
        format!("wiki-receipt-{}", self.receipts)
    }
}

const PLAN_HASH: &str = "3b1f0000000000000000000000000000000000000000000000000000000000aa";

/// The folder of a recorded case, and the sources it lists in their recorded order.
fn scripted(files: &Json, page: &Json, now: &str) -> (Vec<CompileSource>, Scripted) {
    let entries = files.entries().unwrap();
    let sources = entries
        .iter()
        .map(|(path, file)| CompileSource {
            path: path.clone(),
            format: file
                .get("format")
                .and_then(Json::as_str)
                .unwrap_or_else(|| path.rsplit('.').next().unwrap())
                .to_string(),
        })
        .collect();
    let files = entries
        .iter()
        .map(|(path, file)| {
            let bytes = (at(file, "unreadable") != &Json::Bool(true))
                .then(|| text(file, "text").into_bytes());
            (path.clone(), bytes)
        })
        .collect();
    let world = Scripted {
        files,
        hash: |_| PLAN_HASH.to_string(),
        page: PageState::of(page),
        related: None,
        index: None,
        now_ms: epoch_ms(now),
        receipts: 0,
    };
    (sources, world)
}

fn execution_value(execution: &ToolExecution) -> Value {
    json!({
        "content": execution.content,
        "isError": execution.is_error,
        "outcome": execution.outcome,
        "target": execution.target,
        "summary": execution.summary,
        "readSlugs": execution.read_slugs,
        "vaultChars": execution.vault_chars,
    })
}

fn measure_value(measure: &Measure) -> Value {
    json!({
        "paragraphs": measure.paragraphs,
        "lines": measure.lines,
        "headings": measure.headings,
    })
}

fn read_value(read: &SourceRead) -> Value {
    let (readable, refusal, truncated, sha256, measure) = match &read.outcome {
        ReadOutcome::Read {
            sha256,
            truncated,
            measure,
        } => (
            true,
            Value::Null,
            *truncated,
            json!(sha256),
            measure_value(measure),
        ),
        ReadOutcome::Refused(refusal) => (false, json!(refusal), false, Value::Null, Value::Null),
    };
    json!({
        "path": read.path, "format": read.format, "readable": readable, "refusal": refusal,
        "truncated": truncated, "sha256": sha256, "measure": measure,
    })
}

fn recorded_read(json: &Json) -> SourceRead {
    let refusal = match at(json, "refusal").as_str() {
        None => None,
        Some("needs-a-parser") => Some(CompileSourceRefusal::NeedsAParser),
        Some("unknown-format") => Some(CompileSourceRefusal::UnknownFormat),
        Some("not-in-this-folder") => Some(CompileSourceRefusal::NotInThisFolder),
        Some("path-refused") => Some(CompileSourceRefusal::PathRefused),
        Some("unreadable") => Some(CompileSourceRefusal::Unreadable),
        Some(other) => panic!("a refusal Rust does not have: {other}"),
    };
    let outcome = match refusal {
        Some(refusal) => ReadOutcome::Refused(refusal),
        None => {
            let measure = at(json, "measure");
            let whole = |key| at(measure, key).as_f64().unwrap() as usize;
            ReadOutcome::Read {
                sha256: text(json, "sha256"),
                truncated: at(json, "truncated") == &Json::Bool(true),
                measure: Measure {
                    paragraphs: whole("paragraphs"),
                    lines: whole("lines"),
                    headings: texts(at(measure, "headings")),
                },
            }
        }
    };
    SourceRead {
        path: text(json, "path"),
        format: text(json, "format"),
        outcome,
    }
}

fn recorded_call(step: &Json, id: usize) -> NormalizedToolCall {
    NormalizedToolCall {
        id: format!("call-{id}"),
        name: text(step, "name"),
        args: at(step, "args").clone(),
        args_invalid: at(step, "argsInvalid") == &Json::Bool(true),
    }
}

/// `crypto.subtle` can be missing in a WebView; in Rust a file that was read is always hashed.
const NEVER_UNHASHED: &str = "hash-unavailable";

#[test]
fn every_tool_reply_is_the_recorded_one() {
    let mut steps = 0;
    for case in group(TOOLS_GOLDEN, "executor") {
        let name = text(&case, "name");
        if name == NEVER_UNHASHED {
            continue;
        }
        let (sources, mut world) =
            scripted(at(&case, "files"), at(&case, "page"), &text(&case, "now"));
        world.hash = |path| format!("hash-of-{path}");
        world.related = case.get("related").filter(|one| one.is_object()).cloned();
        let world = std::cell::RefCell::new(world);
        let slugs = texts(at(&case, "wikiSlugs"));
        let model = text(&case, "model");
        let mut shared = Shared(&world);
        let mut tools = Tools::new(
            &sources,
            slugs.iter().map(String::as_str),
            &model,
            at(&case, "pageCap").as_f64().unwrap() as usize,
            &mut shared,
        );
        let replies = at(&case, "replies").as_array().unwrap();
        for (index, step) in at(&case, "steps").as_array().unwrap().iter().enumerate() {
            let Some(call) = step.get("call") else {
                world.borrow_mut().page = PageState::of(at(step, "page"));
                continue;
            };
            let execution = tools.execute(&recorded_call(call, index + 1));
            assert_eq!(
                execution_value(&execution),
                value(&replies[index]),
                "{name}, step {}",
                index + 1
            );
            steps += 1;
        }
        let reads: Vec<Value> = tools.reads().iter().map(read_value).collect();
        assert_eq!(json!(reads), value(at(&case, "reads")), "{name}: reads");
        assert_proposals(tools.proposals(), at(&case, "proposals"), &name);
    }
    assert!(steps > 80, "only {steps} recorded tool calls ran");
}

/// A proposal as the WebView gets it. An unopened source was recorded with every field of a read;
/// the card shows only the path and the reason. The recordings predate `detail`, which must name a
/// sentence the screens have.
fn assert_proposals(proposals: &[super::protocol::WikiPageProposal], recorded: &Json, name: &str) {
    let words: Value =
        serde_json::from_str(include_str!("../../../../../messages/en/library.json")).unwrap();
    let mut proposed = serde_json::to_value(proposals).unwrap();
    for proposal in proposed.as_array_mut().unwrap() {
        for problem in proposal["problems"].as_array_mut().unwrap() {
            let detail = problem.as_object_mut().unwrap().remove("detail").unwrap();
            let key = detail["key"].as_str().unwrap();
            assert!(
                words["wiki"]["problem"][key]["what"].is_string(),
                "{name}: no sentence for {key}"
            );
        }
    }
    let mut recorded = value(recorded);
    for proposal in recorded.as_array_mut().unwrap() {
        for source in proposal["sourcesUnreadable"].as_array_mut().unwrap() {
            let source = source.as_object_mut().unwrap();
            source.retain(|key, _| ["path", "refusal", "truncated"].contains(&key.as_str()));
        }
    }
    assert_eq!(proposed, recorded, "{name}: proposals");
}

/// The folder the test changes while the tools hold it.
struct Shared<'a>(&'a std::cell::RefCell<Scripted>);

impl Surroundings for Shared<'_> {
    fn source(&mut self, path: &str) -> Result<SourceFile, Unreadable> {
        self.0.borrow_mut().source(path)
    }
    fn page(&mut self, slug: &str) -> Result<Option<PageSnapshot>, Unreadable> {
        self.0.borrow_mut().page(slug)
    }
    fn related(&mut self, path: &str, text: &str) -> Option<Json> {
        self.0.borrow_mut().related(path, text)
    }
    fn now_ms(&self) -> i64 {
        self.0.borrow().now_ms
    }
    fn receipt(&mut self) -> String {
        self.0.borrow_mut().receipt()
    }
}

#[test]
fn the_source_text_rules_are_the_recorded_ones() {
    for case in group(TOOLS_GOLDEN, "classifySourceFormat") {
        let word = match SourceFormat::of(&text(&case, "format")) {
            SourceFormat::Text | SourceFormat::Html => "readable",
            SourceFormat::NeedsAParser => "needs-a-parser",
            SourceFormat::Unknown => "unknown-format",
        };
        assert_eq!(word, text(&case, "result"), "{}", text(&case, "name"));
    }
    for case in group(TOOLS_GOLDEN, "sourcePathProblem") {
        // A path that is not text is read as an empty one.
        let path = at(&case, "path").as_str().unwrap_or_default();
        let problem = path_problem(path).map(|found| found.code());
        assert_eq!(
            problem,
            at(&case, "result").as_str(),
            "{}",
            text(&case, "name")
        );
    }
    for case in group(TOOLS_GOLDEN, "stripHtml") {
        assert_eq!(strip_html(&text(&case, "html")), text(&case, "result"));
    }
    for case in group(TOOLS_GOLDEN, "measureSourceText") {
        let measure = measure_value(&Measure::of(&text(&case, "text")));
        assert_eq!(
            measure,
            value(at(&case, "result")),
            "{}",
            text(&case, "name")
        );
    }
    for case in group(TOOLS_GOLDEN, "numberParagraphs") {
        assert_eq!(numbered(&text(&case, "text")), text(&case, "result"));
    }
    for case in group(TOOLS_GOLDEN, "anchorResolves") {
        let resolves = Measure::of(&text(&case, "text")).resolves(&text(&case, "name"));
        assert_eq!(
            Json::Bool(resolves),
            *at(&case, "result"),
            "{}",
            text(&case, "name")
        );
    }
    for case in group(TOOLS_GOLDEN, "wikiSlugFromName") {
        assert_eq!(slug_from_name(&text(&case, "input")), text(&case, "result"));
    }
}

#[test]
fn a_source_is_cut_where_it_was_recorded_and_never_inside_a_character() {
    for case in group(TOOLS_GOLDEN, "decodeSourceText") {
        let name = text(&case, "name");
        let decoded = decode(
            text(&case, "text").as_bytes(),
            SourceFormat::of(&text(&case, "format")),
        );
        let recorded = at(&case, "result");
        assert_eq!(
            (json!(decoded.total_chars), json!(decoded.truncated)),
            (
                value(at(recorded, "totalChars")),
                value(at(recorded, "truncated"))
            ),
            "{name}"
        );
        match at(recorded, "text").get("$utf16") {
            None => assert_eq!(decoded.text, text(recorded, "text"), "{name}"),
            // The recorded text ends in half an emoji, which no request can carry: it reached the
            // model as U+FFFD. Rust leaves the half out.
            Some(units) => {
                let units: Vec<u16> = units
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|unit| unit.as_f64().unwrap() as u16)
                    .collect();
                let whole = String::from_utf16(&units[..units.len() - 1]).unwrap();
                assert_eq!(decoded.text, whole, "{name}");
            }
        }
    }
}

#[test]
fn every_page_is_built_as_recorded() {
    let mut built = 0;
    for case in group(TOOLS_GOLDEN, "buildWikiPageProposal") {
        let name = text(&case, "name");
        let fields = at(&case, "fields");
        let one = |key| at(fields, key).as_str().unwrap_or_default().to_string();
        let list = |key| texts(at(fields, key));
        let recorded_reads = at(&case, "reads").as_array().unwrap();
        if name == NEVER_UNHASHED {
            continue;
        }
        let reads: Vec<SourceRead> = recorded_reads.iter().map(recorded_read).collect();
        let existing = match PageState::of(at(&case, "existing")) {
            PageState::There(page) => Some(page),
            _ => None,
        };
        let proposal = build(
            &PageFields {
                slug: one("slug"),
                title: one("title"),
                summary: one("summary"),
                overview: list("overview"),
                facts: list("facts"),
                decisions: list("decisions"),
                open_questions: list("openQuestions"),
                not_in_sources: list("notInSources"),
            },
            &reads,
            &text(&case, "model"),
            epoch_ms(&text(&case, "now")),
            existing,
        );
        assert_proposals(
            &[proposal],
            &Json::Array(vec![at(&case, "result").clone()]),
            &name,
        );
        built += 1;
    }
    assert!(built > 10);
}

struct RecordedTurn {
    system: String,
    screen: String,
}

/// The system prompt and screen block the turns were recorded with.
fn recorded_texts() -> RecordedTurn {
    let inputs = golden(ENDINGS_GOLDEN).get("inputs").unwrap().clone();
    RecordedTurn {
        system: text(&inputs, "system"),
        screen: "<screen_context>\nlooking_at: (no concept selected \u{2014} the whole map is in view)\nproject_scope: Storefront\nconcepts_on_screen: 0\n</screen_context>".to_string(),
    }
}

fn recorded_exchange(json: &Json) -> WireExchange {
    WireExchange {
        assistant: Adapter::Openai.parse_response(&text(json, "answer")).raw,
        tool_results: at(json, "toolResults")
            .as_array()
            .unwrap_or_default()
            .iter()
            .map(|result| ToolResultPayload {
                id: text(result, "id"),
                name: text(result, "name"),
                content: text(result, "content"),
                is_error: at(result, "isError") == &Json::Bool(true),
            })
            .collect(),
        retry: json.get("retry").map(|retry| Retry {
            expected_tool: text(retry, "expectedTool"),
            instruction: text(retry, "instruction"),
        }),
    }
}

#[test]
fn every_body_and_verdict_is_the_recorded_one() {
    let recorded = recorded_texts();
    for name in ["body", "review"] {
        for case in group(TURNS_GOLDEN, name) {
            let exchanges: Vec<WireExchange> = at(&case, "exchanges")
                .as_array()
                .unwrap()
                .iter()
                .map(recorded_exchange)
                .collect();
            let user_text = text(&case, "userText");
            let assembly = TurnAssembly {
                model: "qwen3:8b",
                system: &recorded.system,
                user_text: &user_text,
                screen_context_block: &recorded.screen,
                exchanges: &exchanges,
                tools: if text(&case, "tools") == "all" {
                    &TOOLS
                } else {
                    &[]
                },
            };
            let label = text(&case, "name");
            if name == "body" {
                assert_eq!(build_body(&assembly), text(&case, "body"), "{label}");
                continue;
            }
            let parsed = Adapter::Openai.parse_response(&text(&case, "response"));
            let verdict = match review(&assembly, &parsed) {
                Review::Accept => json!({ "action": "accept" }),
                Review::Retry {
                    expected_tool,
                    message,
                } => {
                    json!({ "action": "retry", "expectedTool": expected_tool, "message": message })
                }
                Review::Fail { message, .. } => json!({ "action": "fail", "message": message }),
            };
            assert_eq!(verdict, value(at(&case, "verdict")), "{label}");
        }
    }
    for case in group(TURNS_GOLDEN, "response") {
        let parsed = Adapter::Openai.parse_response(&text(&case, "body"));
        let recorded = at(&case, "parsed");
        let calls: Vec<Value> = parsed
            .tool_calls
            .iter()
            .map(|call| {
                json!({
                    "id": call.id, "name": call.name, "args": value(&call.args),
                    "argsInvalid": call.args_invalid,
                })
            })
            .collect();
        assert_eq!(
            json!(calls),
            value(at(recorded, "toolCalls")),
            "{}",
            text(&case, "name")
        );
        assert_eq!(parsed.text, text(recorded, "text"));
        assert_eq!(parsed.stop.name(), text(recorded, "stop"));
        assert_eq!(
            parsed.error_message.as_deref(),
            recorded.get("errorMessage").and_then(Json::as_str)
        );
    }
}

#[test]
fn the_texts_the_library_sends_are_the_recorded_ones() {
    let inputs = golden(ENDINGS_GOLDEN).get("inputs").unwrap().clone();
    assert_eq!(
        SCREEN_CONTEXT_BLOCK,
        text(&inputs, "shippedScreenContextBlock")
    );
    assert_eq!(value(at(&inputs, "roundCap")), json!(COMPILE_ROUND_CAP));
    for system in at(&inputs, "systems").as_array().unwrap() {
        assert_eq!(
            system_prompt(
                &text(system, "model"),
                &texts(at(system, "targets")),
                &texts(at(system, "reviewPages")),
            ),
            text(system, "text")
        );
    }
    let targets = ["sources/quarter-plan.md", "sources/finance.pdf"].map(str::to_string);
    assert_eq!(
        system_prompt("qwen3:8b", &targets, &[]),
        text(&inputs, "system")
    );
}

#[test]
fn the_tool_list_names_every_format_the_reader_knows() {
    let described = &TOOLS[0].description;
    assert!(described.contains(&READABLE_FORMATS.join(", ")));
    assert!(described.contains(&PARSER_FORMATS.join(", ")));
    let read_only: Vec<bool> = TOOLS.iter().map(|tool| tool.read_only).collect();
    assert_eq!(read_only, [true, true, false]);
}

/// A runner that answers each request as recorded.
struct Runner<'a> {
    stopped: &'a Cell<bool>,
    steps: VecDeque<Json>,
    sends: Vec<(String, SendScope)>,
}

impl Outbound for Runner<'_> {
    fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
        self.sends.push((send.body.to_string(), send.scope.clone()));
        let step = self
            .steps
            .pop_front()
            .expect("no request past the recording");
        if at(&step, "stopped") == &Json::Bool(true) {
            self.stopped.set(true);
        }
        if let Some(message) = at(&step, "fails").as_str() {
            return Err(super::super::rounds_tests::recorded_failure(message));
        }
        Ok(Echo {
            status: at(&step, "status")
                .as_f64()
                .map_or(200, |status| status as u16),
            body: text(&step, "body"),
            key_echoed: false,
            mentions_key: false,
        })
    }
}

struct Events<'a> {
    seen: Vec<AgentTurnEvent>,
    stopped: &'a Cell<bool>,
    /// Stop is pressed while this call, counted from 1, runs.
    stop_in_call: Option<usize>,
}

impl Sink for Events<'_> {
    fn emit(&mut self, event: AgentTurnEvent) {
        let is_result =
            |event: &AgentTurnEvent| matches!(event.body, AgentTurnEventBody::ToolResult { .. });
        let ends_a_call = is_result(&event);
        self.seen.push(event);
        let ran = self.seen.iter().filter(|event| is_result(event)).count();
        if ends_a_call && self.stop_in_call == Some(ran) {
            self.stopped.set(true);
        }
    }
}

fn scope_value(scope: &SendScope) -> Value {
    let tools: Vec<Value> = scope
        .tools
        .iter()
        .map(|tool| json!({ "name": tool.name, "target": tool.target }))
        .collect();
    json!({
        "nodes": scope.nodes, "promptChars": scope.prompt_chars,
        "vaultChars": scope.vault_chars, "tools": tools,
    })
}

/// The notice the recorder wrote for how a turn ended, as `COMPILE_NOTICES` chooses it by code.
fn failure_notice(code: TurnErrorCode, detail: Option<&str>) -> Value {
    let word = match code {
        TurnErrorCode::NetworkFailed => "networkFailed",
        TurnErrorCode::TimedOut => "timedOut",
        TurnErrorCode::RateLimited => "rateLimited",
        TurnErrorCode::Rejected => "rejected",
        TurnErrorCode::ProviderError => "providerError",
        TurnErrorCode::ModelUnknown => "modelUnknown",
        TurnErrorCode::KeyUnreadable => "keyUnreadable",
        TurnErrorCode::ModelInvalid => "modelInvalid",
        TurnErrorCode::AuditBlocked => "auditBlocked",
        TurnErrorCode::AnswerUnrecorded => "answerUnrecorded",
        TurnErrorCode::CloudModel => "cloudModel",
        TurnErrorCode::CloudModelUnconfirmed => "cloudModelUnconfirmed",
        TurnErrorCode::ProviderRefused => "providerRefused",
        TurnErrorCode::ModelStopped => "modelStopped",
        TurnErrorCode::Failed => "failed",
    };
    let detail = detail.map_or(String::new(), |detail| format!(" ({detail})"));
    json!({ "kind": "notice", "code": code, "text": format!("<notice:{word}>{detail}") })
}

/// The events as the WebView's loop kept them for the same turn.
fn recorded_events(events: &[AgentTurnEvent], end: &CompileTurnEnd) -> Vec<Value> {
    let mut out: Vec<Value> = events
        .iter()
        .filter_map(|event| match &event.body {
            AgentTurnEventBody::Text {
                paragraphs,
                grounding,
                sources,
                next_step,
            } => Some(json!({
                "kind": "assistant", "paragraphs": paragraphs, "grounding": grounding,
                "sources": sources, "nextStep": next_step,
            })),
            AgentTurnEventBody::ToolResult {
                call_id,
                name,
                args,
                target,
                sent_chars,
                outcome,
                summary,
                ..
            } => Some(json!({
                "kind": "toolLine",
                "call": {
                    "id": call_id, "name": name, "args": value(&args.0), "target": target,
                    "sentChars": sent_chars, "outcome": outcome, "summary": summary,
                },
            })),
            AgentTurnEventBody::Notice { code, round, cap } => {
                let text = match code {
                    NoticeCode::RoundCap => "<notice:roundCap>".to_string(),
                    NoticeCode::NoToolCall => {
                        format!("<notice:noToolCall round={round} cap={cap}>")
                    }
                    NoticeCode::OutputLimit => "<notice:outputLimit>".to_string(),
                };
                Some(json!({ "kind": "notice", "code": code, "text": text }))
            }
            _ => None,
        })
        .collect();
    match end {
        CompileTurnEnd::Done { .. } => {}
        CompileTurnEnd::Cancelled => {
            out.push(json!({ "kind": "notice", "code": "aborted", "text": "<notice:aborted>" }));
        }
        CompileTurnEnd::Failed { code, detail } => {
            out.push(failure_notice(*code, detail.as_deref()));
        }
    }
    out
}

/// Runs one recorded turn over the scripted folder and runner and holds it to the recording.
fn assert_turn(case: &Json, steps: VecDeque<Json>, files: &Json) {
    let name = text(case, "name");
    let recorded = recorded_texts();
    let question = text(case, "question");
    let (sources, mut world) =
        scripted(files, at(case, "existingPage"), "2027-03-04T05:06:07.089Z");
    let slugs = texts(at(case, "wikiSlugs"));
    let stopped = Cell::new(at(case, "stoppedBeforeStart") == &Json::Bool(true));
    let mut runner = Runner {
        stopped: &stopped,
        steps,
        sends: Vec::new(),
    };
    let mut events = Events {
        seen: Vec::new(),
        stopped: &stopped,
        stop_in_call: at(case, "stoppedInCall").as_f64().map(|call| call as usize),
    };
    let tools = Tools::new(
        &sources,
        slugs.iter().map(String::as_str),
        "qwen3:8b",
        COMPILE_PAGES_PER_TURN,
        &mut world,
    );
    let end = run_turn(
        Spoken {
            model: "qwen3:8b",
            system: &recorded.system,
            screen_context_block: &recorded.screen,
            brief: &question,
        },
        &TOOLS,
        tools,
        &mut runner,
        &mut events,
        &|| stopped.get(),
    );

    let sends = at(case, "sends").as_array().unwrap();
    assert_eq!(
        runner.sends.len(),
        sends.len(),
        "{name}: how many were sent"
    );
    for (index, ((body, scope), sent)) in runner.sends.iter().zip(sends).enumerate() {
        let label = format!("{name}, send {}", index + 1);
        if let Some(recorded) = sent.get("body") {
            assert_eq!(*body, text_of(recorded), "{label}");
        }
        if let Some(chars) = sent.get("bodyChars") {
            assert_eq!(json!(counted_chars(body)), value(chars), "{label}");
        }
        assert_eq!(scope_value(scope), value(at(sent, "scope")), "{label}");
        assert_eq!(scope.prompt_chars, counted_chars(body), "{label}");
    }

    let turn = at(case, "turn");
    let mut recorded_list = value(at(turn, "events"));
    // The first is the person's own brief.
    recorded_list.as_array_mut().unwrap().remove(0);
    assert_eq!(
        json!(recorded_events(&events.seen, &end)),
        recorded_list,
        "{name}: events"
    );
    let status = match &end {
        CompileTurnEnd::Done { .. } => "done",
        CompileTurnEnd::Cancelled => "aborted",
        CompileTurnEnd::Failed { .. } => "failed",
    };
    assert_eq!(status, text(turn, "status"), "{name}");
    let totals = events.seen.iter().rev().find_map(|event| match event.body {
        AgentTurnEventBody::Sent {
            rounds_used,
            sent_chars,
            audit_count,
        } => Some((rounds_used, sent_chars, audit_count)),
        _ => None,
    });
    let (rounds, chars, audits) = totals.unwrap_or_default();
    assert_eq!(
        json!([rounds, chars, audits]),
        json!([
            value(at(turn, "roundsUsed")),
            value(at(turn, "sentChars")),
            value(at(turn, "auditCount"))
        ]),
        "{name}: totals"
    );
    let seqs: Vec<u32> = events.seen.iter().map(|event| event.seq).collect();
    assert_eq!(seqs, (1..=seqs.len() as u32).collect::<Vec<_>>(), "{name}");
    // The hook dropped the proposals of a stopped or failed turn; Rust does not send them.
    if let CompileTurnEnd::Done { proposals } = &end {
        assert_proposals(proposals, at(case, "proposals"), &name);
    }
}

fn text_of(json: &Json) -> String {
    json.as_str().unwrap().to_string()
}

#[test]
fn every_recorded_turn_sends_shows_and_proposes_the_same() {
    let files = ordered_json::parse(
        r##"{"sources/quarter-plan.md":{"text":"# Quarter plan\n\nWe ship the Library in Q3.\n\nSources stay verbatim."},"sources/finance.pdf":{"text":"%PDF-1.4"}}"##,
    )
    .unwrap();
    for case in group(TURNS_GOLDEN, "turn") {
        let answers = at(at(&case, "script"), "answers").as_array().unwrap();
        let steps = answers
            .iter()
            .map(|answer| Json::object(vec![("body", answer.clone())]))
            .collect();
        assert_turn(&case, steps, &files);
    }
}

#[test]
fn every_recorded_ending_is_the_same() {
    let all = cases(&golden(ENDINGS_GOLDEN));
    assert!(all.len() >= 40);
    let departures = departures();
    for case in all {
        let case = apply_departures(&departures, ENDINGS_GOLDEN, &case_key(&case), &case).unwrap();
        let steps = at(&case, "script").as_array().unwrap().iter().cloned();
        assert_turn(&case, steps.collect(), at(&case, "files"));
    }
}

#[test]
fn the_accumulation_cases_rank_read_and_propose_as_recorded() {
    let recorded = golden("wiki-accumulation.json");
    let distractors = at(at(&recorded, "inputs"), "distractors");
    let index_with = |page: &Json| {
        let mut index = PageIndex::default();
        for page in distractors.as_array().unwrap().iter().chain([page]) {
            index.add(
                &text(page, "slug"),
                &text(page, "title"),
                Some(&text(page, "raw")),
            );
        }
        index
    };
    let mut first: Option<Json> = None;
    for case in cases(&recorded) {
        let name = text(&case, "name");
        let Some(page) = case.get("page") else {
            let index = index_with(first.as_ref().unwrap());
            let found = index.search(&text(&case, "path"), &text(&case, "text"));
            assert_eq!(
                value(&found.to_json()),
                value(at(&case, "retrieval")),
                "{name}"
            );
            continue;
        };
        let target = text(&case, "target");
        let sources = at(&case, "sources");
        let found = index_with(page).search(&target, &text(sources, &target));
        assert_eq!(
            value(&found.to_json()),
            value(at(&case, "retrieval")),
            "{name}"
        );
        first.get_or_insert_with(|| page.clone());

        let files = Json::Object(
            sources
                .entries()
                .unwrap()
                .iter()
                .map(|(path, text)| (path.clone(), Json::object(vec![("text", text.clone())])))
                .collect(),
        );
        let (listed, mut world) = scripted(&files, &Json::Null, "2026-09-10T00:00:00.000Z");
        world.hash = |_| "a".repeat(64);
        world.index = Some(index_with(page));
        world.page = PageState::There(PageSnapshot {
            text: text(page, "raw"),
            mtime: 10,
        });
        let slug = text(page, "slug");
        let mut tools = Tools::new(
            &listed,
            std::iter::once(slug.as_str()),
            "fixture-oracle",
            COMPILE_PAGES_PER_TURN,
            &mut world,
        );
        for (index, step) in at(&case, "steps").as_array().unwrap().iter().enumerate() {
            let reply = tools.execute(&recorded_call(at(step, "call"), index + 1));
            assert_eq!(
                execution_value(&reply),
                value(at(step, "reply")),
                "{name}, step {}",
                index + 1
            );
        }
        assert_proposals(tools.proposals(), at(&case, "proposals"), &name);
    }
}
