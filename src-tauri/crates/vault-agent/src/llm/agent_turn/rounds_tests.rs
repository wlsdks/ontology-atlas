//! `turns.json`: every recorded turn run over in-memory fakes gives the recorded bodies and
//! scopes, server calls and gate questions, and events that fold to the recorded turn.
//! `event-streams.json` holds those events; `ATLAS_WRITE_AGENT_TURN_GOLDENS=1` writes it.

use std::cell::RefCell;

use super::golden_tests::{
    WRITE_ENV, apply_departures, assert_all, assert_case, case_key, cases, departures, golden,
    goldens_dir, number, strings, text, whole,
};
use super::ordered_json::Json;
use super::protocol::{
    AgentTurnEvent, AgentTurnEventBody, AgentTurnRequest, NoticeCode, ProviderName, ShownKind,
    ToolGate, ToolOutcome, TurnErrorCode,
};
use super::provider::AgentTool;
use super::provider_tests::catalog;
use super::rounds::{
    Echo, Gate, Outbound, OutboundSend, Ports, SendFailure, Server, Sink, StopFlag, Tell, run_turn,
};
use super::tool_branches::{GateAnswer, GateQuestion, ServerReply};

const EVENT_STREAMS: &str = "event-streams.json";
const STREAMS_ABOUT: &str = "The events the Rust runner emits for every scenario of typescript/turns.json, in the order and form the panel receives them, run over in-memory fakes (rounds_tests.rs). Written with ATLAS_WRITE_AGENT_TURN_GOLDENS=1; compared without it.";

#[derive(serde::Serialize)]
struct Stream {
    provider: String,
    name: String,
    events: Vec<AgentTurnEvent>,
}

#[derive(serde::Serialize)]
struct Streams {
    about: &'static str,
    cases: Vec<Stream>,
}

/// What every fake saw, in the order it happened.
#[derive(Default)]
struct Recorder {
    sends: Vec<Json>,
    server_calls: Vec<Json>,
    gates: Vec<Json>,
    write_hooks: Vec<Json>,
    events: Vec<AgentTurnEvent>,
}

struct Script {
    answers: Vec<Json>,
    server: Vec<Json>,
    read: Vec<Json>,
    preview: Vec<Json>,
    apply: Vec<Json>,
    stop_during_server_call: Option<usize>,
    stop_after_send: Option<usize>,
    stop_before_send: bool,
}

fn list(value: Option<&Json>) -> Vec<Json> {
    value.and_then(Json::as_array).unwrap_or_default().to_vec()
}

fn count_at(value: Option<&Json>, key: &str) -> Option<usize> {
    whole(value?.get(key)?)
}

impl Script {
    fn of(case: &Json) -> Self {
        let script = case.get("script").unwrap();
        let gates = script.get("gates");
        let stop = script.get("stop");
        Self {
            answers: list(script.get("answers")),
            server: list(script.get("server")),
            read: list(gates.and_then(|gates| gates.get("read"))),
            preview: list(gates.and_then(|gates| gates.get("preview"))),
            apply: list(gates.and_then(|gates| gates.get("apply"))),
            stop_during_server_call: count_at(stop, "duringServerCall"),
            stop_after_send: count_at(stop, "afterSend"),
            stop_before_send: stop.and_then(|stop| stop.get("beforeSend")).is_some(),
        }
    }
}

struct World<'a> {
    provider: String,
    script: Script,
    tools: Vec<AgentTool>,
    recorder: Recorder,
    stop: &'a StopFlag,
}

/// A failure the TypeScript loop recorded as its thrown text, as the Rust send names it.
pub(super) fn recorded_failure(thrown: &str) -> SendFailure {
    match thrown {
        "cancelled" => SendFailure::Cancelled,
        "connection-refused" | "request-failed: connection refused" => SendFailure::Unreachable,
        "cloud-model-refused" => SendFailure::CloudModel,
        "the operation timed out" => SendFailure::TimedOut,
        _ if thrown.starts_with("timed-out:") => SendFailure::TimedOut,
        _ if thrown.starts_with("audit-blocked:") => SendFailure::AuditBlocked,
        _ if thrown.starts_with("cloud-model-unconfirmed") => SendFailure::CloudModelUnconfirmed,
        other => panic!("no Rust failure for the recorded {other:?}"),
    }
}

/// Each part the runner holds is a handle on one world; the runner asks one part at a time.
struct Fakes<'w, 'a>(&'w RefCell<World<'a>>);

impl Outbound for Fakes<'_, '_> {
    fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
        let mut world = self.0.borrow_mut();
        let world = &mut *world;
        let recorder = &mut world.recorder;
        let tools = send
            .scope
            .tools
            .iter()
            .map(|tool| {
                Json::object(vec![
                    ("name", Json::str(&tool.name)),
                    ("target", Json::str(&tool.target)),
                ])
            })
            .collect();
        recorder.sends.push(Json::object(vec![
            ("provider", Json::str(&world.provider)),
            ("model", Json::str(send.model)),
            ("question", Json::str(send.question)),
            ("body", Json::str(send.body)),
            (
                "scope",
                Json::object(vec![
                    ("nodes", strings(&send.scope.nodes)),
                    ("promptChars", number(send.scope.prompt_chars)),
                    ("vaultChars", number(send.scope.vault_chars)),
                    ("tools", Json::Array(tools)),
                ]),
            ),
        ]));
        let send_number = recorder.sends.len();
        if world.script.stop_after_send == Some(send_number) {
            world.stop.request();
        }
        let step = world
            .script
            .answers
            .get(send_number - 1)
            .unwrap_or_else(|| panic!("no scripted provider answer for send {send_number}"));
        if let Some(thrown) = step.get("throws") {
            return Err(recorded_failure(thrown.as_str().unwrap()));
        }
        if step.get("dropped").is_some() {
            return Err(SendFailure::Cancelled);
        }
        Ok(Echo {
            status: step
                .get("status")
                .map_or(200, |status| whole(status).unwrap()),
            body: text(step, "body"),
            key_echoed: false,
            mentions_key: false,
        })
    }
}

impl Server for Fakes<'_, '_> {
    fn tools(&self) -> Vec<AgentTool> {
        self.0.borrow().tools.clone()
    }

    fn call(&mut self, name: &str, args: &Json) -> Result<ServerReply, String> {
        let mut world = self.0.borrow_mut();
        let world = &mut *world;
        let recorder = &mut world.recorder;
        recorder.server_calls.push(Json::object(vec![
            ("name", Json::str(name)),
            ("args", args.clone()),
        ]));
        let calls = recorder.server_calls.len();
        if world.script.stop_during_server_call == Some(calls) {
            world.stop.request();
        }
        let step = world
            .script
            .server
            .get(calls - 1)
            .unwrap_or_else(|| panic!("no scripted server reply for call {calls} ({name})"));
        if let Some(thrown) = step.get("throws") {
            return Err(thrown.as_str().unwrap().to_string());
        }
        if step.get("unavailable").is_some() {
            return Err("desktop_bridge_unavailable".to_string());
        }
        Ok(ServerReply {
            text: text(step, "text"),
            is_error: matches!(step.get("isError"), Some(Json::Bool(true))),
            wrote_nothing: false,
        })
    }

    fn folder_to_connect(&self, _project: Option<&str>) -> Option<String> {
        None
    }
}

/// The next scripted answer; an unscripted question answers yes.
fn next_answer(queue: &mut Vec<Json>, said_yes: impl Fn(&Json) -> bool) -> bool {
    if queue.is_empty() {
        true
    } else {
        said_yes(&queue.remove(0))
    }
}

/// Answers as the panel's policy functions did, asking (and logging) only the questions the
/// TypeScript executor asked.
impl Gate for Fakes<'_, '_> {
    fn ask(&mut self, question: &GateQuestion<'_>, _: &mut Tell<'_>) -> Option<GateAnswer> {
        let mut world = self.0.borrow_mut();
        let World {
            script, recorder, ..
        } = &mut *world;
        let mut log = |kind: &str, args: Json, answer: bool| {
            recorder.gates.push(Json::object(vec![
                ("question", Json::str(kind)),
                ("name", Json::str(question.name)),
                ("args", args),
                ("answer", Json::Bool(answer)),
            ]));
        };
        if question.gate == ToolGate::Read {
            let send = next_answer(&mut script.read, |answer| *answer == Json::Bool(true));
            log("read", question.args.clone(), send);
            return Some(GateAnswer::Read { send });
        }
        let asks_preview = matches!(question.args.get("confirm"), Some(Json::Bool(false)));
        let mut may_preview = true;
        if question.previews {
            may_preview = next_answer(&mut script.preview, |answer| *answer == Json::Bool(true));
            let preview_args = question.args.with_key("confirm", Json::Bool(false));
            log("preview", preview_args, may_preview);
        }
        let mut apply = false;
        if !asks_preview {
            apply = next_answer(&mut script.apply, |answer| {
                answer.get("apply") == Some(&Json::Bool(true))
            });
            log("apply", question.args.clone(), apply);
        }
        if apply && !asks_preview {
            recorder.write_hooks.push(Json::object(vec![
                ("hook", Json::str("beforeWrite")),
                ("name", Json::str(question.name)),
            ]));
        }
        Some(GateAnswer::Write { apply, may_preview })
    }
}

impl Sink for Fakes<'_, '_> {
    fn emit(&mut self, event: AgentTurnEvent) {
        let recorder = &mut self.0.borrow_mut().recorder;
        if let AgentTurnEventBody::ToolResult {
            name,
            outcome,
            applied: true,
            ..
        } = &event.body
        {
            recorder.write_hooks.push(Json::object(vec![
                ("hook", Json::str("onWriteSent")),
                ("name", Json::str(name)),
                ("isError", Json::Bool(*outcome == ToolOutcome::Error)),
            ]));
        }
        recorder.events.push(event);
    }
}

/// `formatScreenContextBlock`, for the recorded snapshots.
fn screen_context_block(snapshot: &Json) -> String {
    let field = |key: &str| {
        snapshot
            .get(key)
            .and_then(Json::as_str)
            .filter(|v| !v.is_empty())
    };
    let mut lines = Vec::new();
    match field("focusedSlug") {
        Some(slug) => lines.push(format!(
            "looking_at: {slug}{}{}",
            field("focusedTitle").map_or_default(|t| format!(" ({t})")),
            field("focusedKind").map_or_default(|k| format!(" · kind={k}"))
        )),
        None => lines.push("looking_at: (no concept selected — the whole map is in view)".into()),
    }
    if let Some(project) = field("projectTitle") {
        lines.push(format!("project_scope: {project}"));
    }
    let lenses: Vec<String> = list(snapshot.get("lenses"))
        .iter()
        .map(|lens| lens.as_str().unwrap().to_string())
        .collect();
    if !lenses.is_empty() {
        lines.push(format!("active_lenses: {}", lenses.join(", ")));
    }
    lines.push(format!(
        "concepts_on_screen: {}",
        super::ordered_json::to_text(snapshot.get("visibleNodeCount").unwrap())
    ));
    let recent: Vec<String> = list(snapshot.get("recentChanges"))
        .iter()
        .map(|entry| entry.as_str().unwrap().trim().to_string())
        .filter(|entry| !entry.is_empty())
        .take(5)
        .collect();
    if !recent.is_empty() {
        lines.push("recent_changes_in_this_folder (newest first, from git history):".into());
        for entry in recent {
            assert!(
                entry.encode_utf16().count() <= 120,
                "no recorded entry is cut"
            );
            lines.push(format!("  - {entry}"));
        }
    }
    format!("<screen_context>\n{}\n</screen_context>", lines.join("\n"))
}

fn provider_named(name: &str) -> ProviderName {
    match name {
        "anthropic" => ProviderName::Anthropic,
        "openai" => ProviderName::Openai,
        "gemini" => ProviderName::Gemini,
        "local" => ProviderName::Local,
        other => panic!("no provider {other}"),
    }
}

fn notice(code: &str, text: String) -> Json {
    Json::object(vec![
        ("kind", Json::str("notice")),
        ("code", Json::str(code)),
        ("text", Json::String(text)),
    ])
}

fn error_notice(code: TurnErrorCode, detail: Option<&str>) -> Json {
    let (code, key) = match code {
        TurnErrorCode::NetworkFailed => ("network-failed", "networkFailed"),
        TurnErrorCode::TimedOut => ("timed-out", "timedOut"),
        TurnErrorCode::RateLimited => ("rate-limited", "rateLimited"),
        TurnErrorCode::Rejected => ("rejected", "rejected"),
        TurnErrorCode::ProviderError => ("provider-error", "providerError"),
        TurnErrorCode::ModelUnknown => ("model-unknown", "modelUnknown"),
        TurnErrorCode::KeyUnreadable => ("key-unreadable", "keyUnreadable"),
        TurnErrorCode::ModelInvalid => ("model-invalid", "modelInvalid"),
        TurnErrorCode::AuditBlocked => ("audit-blocked", "auditBlocked"),
        TurnErrorCode::AnswerUnrecorded => ("answer-unrecorded", "answerUnrecorded"),
        TurnErrorCode::CloudModel => ("cloud-model", "cloudModel"),
        TurnErrorCode::CloudModelUnconfirmed => {
            ("cloud-model-unconfirmed", "cloudModelUnconfirmed")
        }
        TurnErrorCode::ProviderRefused => ("provider-refused", "providerRefused"),
        TurnErrorCode::ModelStopped => ("model-stopped", "modelStopped"),
        TurnErrorCode::ModelWithoutTools => ("model-without-tools", "modelWithoutTools"),
        TurnErrorCode::Failed => ("failed", "failed"),
    };
    let text = match detail {
        Some(detail) => format!("<notice:{key}> ({detail})"),
        None => format!("<notice:{key}>"),
    };
    notice(code, text)
}

fn outcome_name(outcome: ToolOutcome) -> &'static str {
    match outcome {
        ToolOutcome::Ok => "ok",
        ToolOutcome::Error => "error",
        ToolOutcome::BlockedWrite => "blocked-write",
        ToolOutcome::UnknownTool => "unknown-tool",
        ToolOutcome::ArgsInvalid => "args-invalid",
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The panel's turn, folded from the events as the panel draws them, with its progress
/// snapshots: the start, each tool row, the end.
fn fold(case: &Json, events: &[AgentTurnEvent]) -> (Json, Json) {
    let mut drawn = vec![Json::object(vec![
        ("kind", Json::str("user")),
        ("text", Json::str(&text(case, "question"))),
        ("screenContext", case.get("screenContext").unwrap().clone()),
    ])];
    let (mut rounds, mut sent, mut audits) = (0, 0, 0);
    let mut status = "running";
    let mut progress = Vec::new();
    let snapshot = |status: &str, rounds, sent, audits, drawn: &[Json]| {
        Json::object(vec![
            ("status", Json::str(status)),
            ("roundsUsed", number(rounds)),
            ("sentChars", number(sent)),
            ("auditCount", number(audits)),
            (
                "events",
                Json::Array(
                    drawn
                        .iter()
                        .map(|event| event.get("kind").unwrap().clone())
                        .collect(),
                ),
            ),
        ])
    };
    progress.push(snapshot(status, rounds, sent, audits, &drawn));
    for event in events {
        match &event.body {
            AgentTurnEventBody::Sent {
                rounds_used,
                sent_chars,
                audit_count,
            } => {
                rounds = *rounds_used as usize;
                sent = *sent_chars as usize;
                audits = *audit_count as usize;
            }
            AgentTurnEventBody::Text {
                paragraphs,
                grounding,
                sources,
                next_step,
            } => drawn.push(Json::object(vec![
                ("kind", Json::str("assistant")),
                (
                    "paragraphs",
                    Json::Array(
                        paragraphs
                            .iter()
                            .map(|paragraph| {
                                Json::object(vec![
                                    ("text", Json::str(&paragraph.text)),
                                    ("citations", strings(&paragraph.citations)),
                                ])
                            })
                            .collect(),
                    ),
                ),
                (
                    "grounding",
                    Json::str(match grounding {
                        super::protocol::Grounding::Grounded => "grounded",
                        super::protocol::Grounding::Uncited => "uncited",
                        super::protocol::Grounding::Unread => "unread",
                    }),
                ),
                ("sources", strings(sources)),
                (
                    "nextStep",
                    next_step.as_deref().map_or(Json::Null, Json::str),
                ),
            ])),
            AgentTurnEventBody::ToolResult {
                call_id,
                name,
                args,
                target,
                sent_chars,
                outcome,
                summary,
                ..
            } => {
                drawn.push(Json::object(vec![
                    ("kind", Json::str("toolLine")),
                    (
                        "call",
                        Json::object(vec![
                            ("id", Json::str(call_id)),
                            ("name", Json::str(name)),
                            ("args", args.0.clone()),
                            ("target", Json::str(target)),
                            ("sentChars", number(*sent_chars as usize)),
                            ("outcome", Json::str(outcome_name(*outcome))),
                            ("summary", Json::str(summary)),
                        ]),
                    ),
                ]));
                progress.push(snapshot(status, rounds, sent, audits, &drawn));
            }
            AgentTurnEventBody::Notice { code, round, cap } => drawn.push(match code {
                NoticeCode::RoundCap => notice("round-cap", "<notice:roundCap>".into()),
                NoticeCode::NoToolCall => notice(
                    "no-tool-call",
                    format!("<notice:noToolCall round={round} cap={cap}>"),
                ),
                NoticeCode::OutputLimit => notice("output-limit", "<notice:outputLimit>".into()),
            }),
            AgentTurnEventBody::ToolCall { .. }
            | AgentTurnEventBody::WriteHeld { .. }
            | AgentTurnEventBody::UndoOpened { .. }
            | AgentTurnEventBody::SettingAsked { .. }
            | AgentTurnEventBody::WriteWaits { .. } => {}
            AgentTurnEventBody::Done => status = "done",
            AgentTurnEventBody::Cancelled => {
                drawn.push(notice("aborted", "<notice:aborted>".into()));
                status = "aborted";
            }
            AgentTurnEventBody::Error { code, detail } => {
                drawn.push(error_notice(*code, detail.as_deref()));
                status = "failed";
            }
        }
        if matches!(
            event.body,
            AgentTurnEventBody::Done
                | AgentTurnEventBody::Cancelled
                | AgentTurnEventBody::Error { .. }
        ) {
            progress.push(snapshot(status, rounds, sent, audits, &drawn));
        }
    }
    let turn = Json::object(vec![
        ("id", Json::str("<turn-id>")),
        ("events", Json::Array(drawn)),
        ("roundsUsed", number(rounds)),
        ("sentChars", number(sent)),
        ("auditCount", number(audits)),
        ("status", Json::str(status)),
    ]);
    (turn, Json::Array(progress))
}

fn held_writes(events: &[AgentTurnEvent]) -> Json {
    Json::Array(
        events
            .iter()
            .filter_map(|event| match &event.body {
                AgentTurnEventBody::WriteHeld {
                    held_id,
                    name,
                    args,
                    shown,
                    shown_kind,
                    ..
                } => Some(Json::object(vec![
                    ("id", Json::str(held_id)),
                    ("name", Json::str(name)),
                    ("args", args.0.clone()),
                    ("shown", Json::str(shown)),
                    (
                        "shownKind",
                        Json::str(match shown_kind {
                            ShownKind::Preview => "preview",
                            ShownKind::Arguments => "arguments",
                        }),
                    ),
                ])),
                _ => None,
            })
            .collect(),
    )
}

struct Ran {
    events: Vec<AgentTurnEvent>,
    computed: Vec<(&'static str, Json)>,
}

fn run_case(case: &Json, system: &str, tools: &[AgentTool]) -> Ran {
    let stop = StopFlag::default();
    let script = Script::of(case);
    if script.stop_before_send {
        stop.request();
    }
    let provider = text(case, "provider");
    let request = AgentTurnRequest {
        conversation_id: "conversation-1".into(),
        vault_path: "/vault".into(),
        provider: provider_named(&provider),
        base_url: None,
        model: Some(text(case, "model")),
        system: system.to_string(),
        question: text(case, "question"),
        screen_context_block: screen_context_block(case.get("screenContext").unwrap()),
        construction: matches!(case.get("construction"), Some(Json::Bool(true))),
    };
    let world = RefCell::new(World {
        provider,
        script,
        tools: tools.to_vec(),
        recorder: Recorder::default(),
        stop: &stop,
    });
    let summary = run_turn(
        &request,
        Ports {
            outbound: &mut Fakes(&world),
            server: &mut Fakes(&world),
            gate: &mut Fakes(&world),
            sink: &mut Fakes(&world),
        },
        &stop,
    );
    let recorder = world.into_inner().recorder;
    let (turn, progress) = fold(case, &recorder.events);
    let writes_sent = recorder
        .write_hooks
        .iter()
        .filter(|hook| hook.get("hook") == Some(&Json::str("beforeWrite")))
        .count();
    let computed = vec![
        // What the fakes were scripted with: a departure may answer a send the recording never made.
        ("script", case.get("script").unwrap().clone()),
        ("sends", Json::Array(recorder.sends)),
        ("serverCalls", Json::Array(recorder.server_calls)),
        ("gates", Json::Array(recorder.gates)),
        ("writeHooks", Json::Array(recorder.write_hooks)),
        ("turn", turn),
        ("readSlugs", strings(&summary.read_slugs)),
        ("progress", progress),
        ("heldWrites", held_writes(&recorder.events)),
        ("writesSent", number(writes_sent)),
    ];
    Ran {
        events: recorder.events,
        computed,
    }
}

#[test]
fn every_recorded_turn_runs_the_same_over_fakes() {
    let all = departures();
    let file = golden("turns.json");
    let system = file
        .get("inputs")
        .and_then(|inputs| inputs.get("systems"))
        .and_then(|systems| systems.get("panel"))
        .and_then(Json::as_str)
        .unwrap()
        .to_string();
    let required: Vec<String> = list(
        file.get("inputs")
            .and_then(|inputs| inputs.get("requiredScenarios")),
    )
    .iter()
    .map(|name| name.as_str().unwrap().to_string())
    .collect();
    let tools = catalog();
    let cases = cases(&file);
    for name in &required {
        assert!(
            cases.iter().any(|case| text(case, "name") == *name),
            "no recorded scenario {name}"
        );
    }

    let mut streams = Vec::new();
    let results: Vec<_> = cases
        .iter()
        .map(|case| {
            let departed = apply_departures(&all, "turns.json", &case_key(case), case).unwrap();
            let ran = run_case(&departed, &system, &tools);
            streams.push(Stream {
                provider: text(case, "provider"),
                name: text(case, "name"),
                events: ran.events,
            });
            assert_case(&all, "turns.json", case, ran.computed)
        })
        .collect();
    assert_eq!(cases.len(), 32);
    assert_all(results, cases.len());

    let written = serde_json::to_string_pretty(&Streams {
        about: STREAMS_ABOUT,
        cases: streams,
    })
    .unwrap()
        + "\n";
    let path = goldens_dir().join(EVENT_STREAMS);
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &written).unwrap();
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed == written,
        "{EVENT_STREAMS} differs from what the runner emits; rerun with {WRITE_ENV}=1"
    );
}

/// Stop can drop a request in flight before the flag is read; the turn still ends cancelled,
/// with nothing counted for the send that never came back.
#[test]
fn a_send_that_stop_dropped_ends_the_turn_cancelled() {
    let file = golden("turns.json");
    let mut case = cases(&file).into_iter().next().unwrap();
    let script =
        super::ordered_json::parse(r#"{"answers":[{"dropped":true}],"server":[]}"#).unwrap();
    let Json::Object(entries) = &mut case else {
        unreachable!()
    };
    entries
        .iter_mut()
        .find(|(key, _)| key == "script")
        .unwrap()
        .1 = script;
    let ran = run_case(&case, "system", &catalog());
    let kinds: Vec<_> = ran.events.iter().map(|event| event.body.clone()).collect();
    assert_eq!(kinds, [AgentTurnEventBody::Cancelled]);
}

/// The recorded round-cap scenario with its wrap-up answer replaced.
fn wrap_up_answering(answer: Json) -> Vec<AgentTurnEvent> {
    let file = golden("turns.json");
    let mut case = cases(&file)
        .into_iter()
        .find(|case| text(case, "name") == "round-cap-and-wrap-up")
        .unwrap();
    let Json::Object(entries) = &mut case else {
        unreachable!()
    };
    let script = &mut entries
        .iter_mut()
        .find(|(key, _)| key == "script")
        .unwrap()
        .1;
    let Json::Object(script) = script else {
        unreachable!()
    };
    let answers = &mut script
        .iter_mut()
        .find(|(key, _)| key == "answers")
        .unwrap()
        .1;
    let Json::Array(answers) = answers else {
        unreachable!()
    };
    *answers.last_mut().unwrap() = answer;
    run_case(&case, "system", &catalog()).events
}

fn last_two(events: &[AgentTurnEvent]) -> Vec<AgentTurnEventBody> {
    events[events.len() - 2..]
        .iter()
        .map(|event| event.body.clone())
        .collect()
}

#[test]
fn a_wrap_up_answered_with_an_error_status_ends_the_turn_with_its_notice() {
    let events = wrap_up_answering(
        super::ordered_json::parse(r#"{"status":429,"body":"{\"error\":\"slow down\"}"}"#).unwrap(),
    );
    let ending = last_two(&events);
    assert!(
        matches!(
            ending[0],
            AgentTurnEventBody::Sent {
                rounds_used: 7,
                audit_count: 7,
                ..
            }
        ),
        "{ending:?}"
    );
    assert_eq!(
        ending[1],
        AgentTurnEventBody::Error {
            code: TurnErrorCode::RateLimited,
            detail: None
        }
    );
}

#[test]
fn an_audit_blocked_wrap_up_shows_its_notice() {
    let blocked = format!(
        "{}the audit log could not be written",
        crate::llm::logged::AUDIT_BLOCKED_PREFIX
    );
    let events = wrap_up_answering(Json::object(vec![("throws", Json::String(blocked))]));
    assert_eq!(
        events.last().unwrap().body,
        AgentTurnEventBody::Error {
            code: TurnErrorCode::AuditBlocked,
            detail: None
        }
    );
    assert!(
        !events
            .iter()
            .any(|event| matches!(event.body, AgentTurnEventBody::Notice { .. }))
    );
}
