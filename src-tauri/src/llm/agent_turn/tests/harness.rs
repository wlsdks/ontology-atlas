//! Runs a turn the way `agent_turn` does, through a real ticket, the blocking pool and a channel
//! whose every byte is kept, with the loopback provider as the network, a planted key and the
//! fake MCP child as the tool server.

use std::net::SocketAddr;
use std::path::Path;
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::ipc::{Channel, InvokeResponseBody};

use super::super::command::{Deps, answer_gate, drive};
use super::super::golden_tests::{
    apply_departures, as_sent_now, case_key, cases, departures, golden, text,
};
use super::super::ordered_json::{self, Json};
use super::super::outbound::{Keys, Network, Transport};
use super::super::protocol::{AgentTurnRequest, GateAnswer, ProviderName};
use super::super::scope::counted_chars;
use crate::llm::http::{self, Answer, Call, Failure, Route, Stop};
use crate::llm::requests;
use crate::llm_audit::AuditReservation;
use crate::vault_agent_tools::tests::{RECEIVED_CALLS, SCRIPTED_REPLIES, fake_program};

/// A hang detector, not a budget: no turn here takes more than a few seconds.
pub(super) const HANG: Duration = Duration::from_secs(60);
/// The key every vendor turn here reads; it must never cross to the panel or reach a line.
pub(super) const KEY_MARKER: &str = "sk-ant-key-marker-7d1f0c5e9b";

/// Waits for `ready`, looking every few milliseconds, until the hang detector gives up.
pub(super) fn wait_until(what: &str, mut ready: impl FnMut() -> bool) {
    let started = Instant::now();
    while !ready() {
        assert!(started.elapsed() < HANG, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(2));
    }
}

pub(super) struct PlantedKey;

impl Keys for PlantedKey {
    fn key(&self, _provider: &'static str) -> Result<String, String> {
        Ok(KEY_MARKER.to_string())
    }
}

struct NoKey;

impl Keys for NoKey {
    fn key(&self, provider: &'static str) -> Result<String, String> {
        panic!("a local turn read the key of {provider}")
    }
}

/// The vendor's address, path kept, swapped for the loopback provider's. Headers, body and
/// bounds are the call's own, so the provider sees the key header the app would send.
pub(super) fn to_loopback(url: &str, address: SocketAddr) -> String {
    let after_scheme = url.split_once("://").map_or(url, |(_, rest)| rest);
    let path = after_scheme.find('/').map_or("/", |at| &after_scheme[at..]);
    format!("http://{address}{path}")
}

pub(super) struct ToLoopback(pub SocketAddr);

impl Transport for ToLoopback {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test's stand-in for `Network::post`, to the loopback provider"
    )]
    fn post(
        &self,
        _line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        let url = to_loopback(call.url, self.0);
        let rerouted = Call {
            url: &url,
            route: Route::for_url(&url),
            ..*call
        };
        http::send(&rerouted, stop, None)
    }
}

pub(super) fn local_deps() -> Deps {
    Deps {
        transport: Arc::new(Network),
        keys: Arc::new(NoKey),
        program: Arc::new(fake_program),
    }
}

pub(super) fn vendor_deps(provider: SocketAddr) -> Deps {
    Deps {
        transport: Arc::new(ToLoopback(provider)),
        keys: Arc::new(PlantedKey),
        program: Arc::new(fake_program),
    }
}

/// How the test panel answers a gated `toolCall` event; `None` leaves it waiting.
pub(super) type Answerer = Arc<dyn Fn(&Value) -> Option<GateAnswer> + Send + Sync>;

pub(super) fn send_every_read_and_hold_every_write() -> Answerer {
    Arc::new(|event: &Value| {
        Some(match event["gate"].as_str() {
            Some("read") => GateAnswer::Read { send: true },
            _ => GateAnswer::Write {
                apply: false,
                may_preview: true,
            },
        })
    })
}

pub(super) fn never_answer() -> Answerer {
    Arc::new(|_: &Value| None)
}

/// One turn in flight and everything its channel carried.
pub(super) struct Run {
    pub window: String,
    pub request_id: String,
    bytes: Arc<Mutex<Vec<u8>>>,
    events: Arc<Mutex<Vec<Value>>>,
    finished: mpsc::Receiver<Result<(), String>>,
    result: Option<Result<(), String>>,
}

pub(super) fn start(window: &str, turn: AgentTurnRequest, deps: Deps, answer: Answerer) -> Run {
    let request_id = requests::registry()
        .prepare(window, Instant::now())
        .unwrap();
    let bytes = Arc::new(Mutex::new(Vec::new()));
    let events = Arc::new(Mutex::new(Vec::new()));
    let channel = Channel::new({
        let bytes = Arc::clone(&bytes);
        let events = Arc::clone(&events);
        let window = window.to_string();
        let request_id = request_id.clone();
        move |body: InvokeResponseBody| {
            let raw = match body {
                InvokeResponseBody::Json(text) => text.into_bytes(),
                InvokeResponseBody::Raw(raw) => raw,
            };
            bytes.lock().unwrap().extend_from_slice(&raw);
            let event: Value = serde_json::from_slice(&raw).unwrap();
            events.lock().unwrap().push(event.clone());
            if event["kind"] == "toolCall"
                && !event["gate"].is_null()
                && let Some(reply) = answer(&event)
            {
                let call_id = event["callId"].as_str().unwrap();
                assert!(answer_gate(&window, &request_id, call_id, reply));
            }
            Ok(())
        }
    });
    let (done, finished) = mpsc::channel();
    std::thread::spawn({
        let window = window.to_string();
        let request_id = request_id.clone();
        move || {
            let result =
                tauri::async_runtime::block_on(drive(window, request_id, turn, channel, deps));
            let _ = done.send(result);
        }
    });
    Run {
        window: window.to_string(),
        request_id,
        bytes,
        events,
        finished,
        result: None,
    }
}

impl Run {
    pub(super) fn events(&self) -> Vec<Value> {
        self.events.lock().unwrap().clone()
    }

    /// Every byte the channel carried, as text.
    pub(super) fn carried(&self) -> String {
        String::from_utf8_lossy(&self.bytes.lock().unwrap()).into_owned()
    }

    pub(super) fn kinds(&self) -> Vec<String> {
        self.events()
            .iter()
            .map(|event| event["kind"].as_str().unwrap_or_default().to_string())
            .collect()
    }

    pub(super) fn has_event(&self, kind: &str) -> bool {
        self.events().iter().any(|event| event["kind"] == kind)
    }

    /// Stop, as `llm_chat_cancel` does it.
    pub(super) fn stop(&self) {
        assert!(requests::cancel(&self.window, &self.request_id));
    }

    /// Neither the key nor any of these reply texts crossed the channel, in any byte.
    pub(super) fn assert_kept_private(&self, reply_markers: &[&str]) {
        let carried = self.carried();
        assert!(
            !carried.contains(KEY_MARKER),
            "the key crossed to the panel"
        );
        for marker in reply_markers {
            assert!(!carried.contains(marker), "a tool reply crossed: {marker}");
        }
    }

    /// The command's answer once it returned, and the last event.
    pub(super) fn finish(&mut self) -> (Result<(), String>, Option<Value>) {
        if self.result.is_none() {
            self.result = Some(
                self.finished
                    .recv_timeout(HANG)
                    .expect("the turn returned within the hang detector"),
            );
        }
        (self.result.clone().unwrap(), self.events().last().cloned())
    }

    /// Finishes and returns the last event's kind, asserting the command itself succeeded.
    pub(super) fn ends_with(&mut self) -> Value {
        let (result, last) = self.finish();
        result.unwrap();
        last.expect("a turn that started sent events")
    }

    pub(super) fn held_ids(&self) -> Vec<String> {
        self.events()
            .iter()
            .filter(|event| event["kind"] == "writeHeld")
            .map(|event| event["heldId"].as_str().unwrap().to_string())
            .collect()
    }
}

pub(super) fn vault(label: &str) -> crate::test_folder::TestFolder {
    crate::test_folder::TestFolder::canonical(&format!("agent-turn-{label}"))
}

/// The fake MCP child of `vault` answers its calls with these replies, in order.
pub(super) fn script_server(vault: &Path, replies: Value) {
    std::fs::write(vault.join(SCRIPTED_REPLIES), replies.to_string()).unwrap();
}

/// The calls the fake MCP child of `vault` received.
pub(super) fn server_calls(vault: &Path) -> Vec<Value> {
    std::fs::read_to_string(vault.join(RECEIVED_CALLS))
        .unwrap_or_default()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

pub(super) fn audit_lines(vault: &Path) -> Vec<Value> {
    std::fs::read_to_string(crate::llm_audit::audit_log_path(vault))
        .unwrap_or_default()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

pub(super) fn turn(
    provider: ProviderName,
    vault: &Path,
    conversation: &str,
    base_url: Option<String>,
) -> AgentTurnRequest {
    AgentTurnRequest {
        conversation_id: conversation.to_string(),
        vault_path: vault.to_string_lossy().into_owned(),
        provider,
        base_url,
        // Read for a local model only; a vendor turn uses its default.
        model: Some("qwen3:8b".into()),
        system: "You read one vault.".into(),
        question: "What is here?".into(),
        screen_context_block: "<screen_context>\nlooking_at: (no concept selected — the whole map is in view)\nconcepts_on_screen: 3\n</screen_context>".into(),
        construction: false,
    }
}

/// An Anthropic answer that makes these tool calls: `(id, name, input)`.
pub(super) fn anthropic_tool_use(calls: &[(&str, &str, Value)]) -> String {
    let content: Vec<Value> = calls
        .iter()
        .map(|(id, name, input)| {
            serde_json::json!({"type": "tool_use", "id": id, "name": name, "input": input})
        })
        .collect();
    serde_json::json!({
        "id": "msg_test",
        "type": "message",
        "role": "assistant",
        "model": "claude-opus-5",
        "content": content,
        "stop_reason": "tool_use"
    })
    .to_string()
}

pub(super) fn anthropic_text(text: &str) -> String {
    serde_json::json!({
        "id": "msg_test",
        "type": "message",
        "role": "assistant",
        "model": "claude-opus-5",
        "content": [{"type": "text", "text": text}],
        "stop_reason": "end_turn"
    })
    .to_string()
}

/// A recorded scenario of `typescript/turns.json`, with the Rust departures applied.
pub(super) struct Recorded {
    pub case: Json,
}

impl Recorded {
    pub(super) fn named(provider: &str, name: &str) -> Recorded {
        let file = golden("turns.json");
        let case = cases(&file)
            .into_iter()
            .find(|case| text(case, "provider") == provider && text(case, "name") == name)
            .unwrap_or_else(|| panic!("no recorded {provider} / {name}"));
        let case = apply_departures(&departures(), "turns.json", &case_key(&case), &case).unwrap();
        Recorded { case }
    }

    pub(super) fn system() -> String {
        golden("turns.json")
            .get("inputs")
            .and_then(|inputs| inputs.get("systems"))
            .and_then(|systems| systems.get("panel"))
            .and_then(Json::as_str)
            .unwrap()
            .to_string()
    }

    fn list(&self, path: &[&str]) -> Vec<Json> {
        let mut at = &self.case;
        for key in path {
            at = at.get(key).unwrap();
        }
        at.as_array().unwrap().to_vec()
    }

    pub(super) fn answers(&self) -> Vec<String> {
        self.list(&["script", "answers"])
            .iter()
            .map(|answer| text(answer, "body"))
            .collect()
    }

    pub(super) fn server_replies(&self) -> Value {
        Value::Array(
            self.list(&["script", "server"])
                .iter()
                .map(|reply| serde_json::json!({"text": text(reply, "text")}))
                .collect(),
        )
    }

    /// `(body, declared scope)` of each send the TypeScript loop made, with the descriptions the
    /// surface has rewritten since (`as_sent_now`), so `promptChars` counts the body sent.
    pub(super) fn sends(&self) -> Vec<(String, Value)> {
        let surface_departures = departures().surface;
        self.list(&["sends"])
            .iter()
            .map(|send| {
                let recorded = text(send, "body");
                let body = as_sent_now(&recorded, &surface_departures);
                let scope = ordered_json::to_text(send.get("scope").unwrap());
                let mut scope: Value = serde_json::from_str(&scope).unwrap();
                if let Some(chars) = scope["promptChars"].as_u64() {
                    let chars = chars as usize + counted_chars(&body) - counted_chars(&recorded);
                    scope["promptChars"] = Value::from(chars);
                }
                (body, scope)
            })
            .collect()
    }

    pub(super) fn server_calls(&self) -> Vec<(String, Value)> {
        self.list(&["serverCalls"])
            .iter()
            .map(|call| {
                let args = ordered_json::to_text(call.get("args").unwrap());
                (text(call, "name"), serde_json::from_str(&args).unwrap())
            })
            .collect()
    }

    pub(super) fn text(&self, key: &str) -> String {
        text(&self.case, key)
    }

    pub(super) fn request(
        &self,
        vault: &Path,
        conversation: &str,
        base_url: Option<String>,
    ) -> AgentTurnRequest {
        let provider = match self.text("provider").as_str() {
            "anthropic" => ProviderName::Anthropic,
            "local" => ProviderName::Local,
            other => panic!("no recorded provider {other}"),
        };
        AgentTurnRequest {
            conversation_id: conversation.to_string(),
            vault_path: vault.to_string_lossy().into_owned(),
            provider,
            base_url,
            model: Some(self.text("model")),
            system: Recorded::system(),
            question: self.text("question"),
            screen_context_block: screen_context_block(self.case.get("screenContext").unwrap()),
            construction: false,
        }
    }
}

/// `formatScreenContextBlock` for the recorded snapshots, as `rounds_tests.rs` writes it.
fn screen_context_block(snapshot: &Json) -> String {
    let field = |key: &str| {
        snapshot
            .get(key)
            .and_then(Json::as_str)
            .filter(|value| !value.is_empty())
    };
    let mut lines = Vec::new();
    match field("focusedSlug") {
        Some(slug) => lines.push(format!(
            "looking_at: {slug}{}{}",
            field("focusedTitle")
                .map(|title| format!(" ({title})"))
                .unwrap_or_default(),
            field("focusedKind")
                .map(|kind| format!(" · kind={kind}"))
                .unwrap_or_default()
        )),
        None => lines.push("looking_at: (no concept selected — the whole map is in view)".into()),
    }
    if let Some(project) = field("projectTitle") {
        lines.push(format!("project_scope: {project}"));
    }
    let lenses: Vec<String> = snapshot
        .get("lenses")
        .and_then(Json::as_array)
        .unwrap_or_default()
        .iter()
        .filter_map(|lens| lens.as_str().map(str::to_string))
        .collect();
    if !lenses.is_empty() {
        lines.push(format!("active_lenses: {}", lenses.join(", ")));
    }
    lines.push(format!(
        "concepts_on_screen: {}",
        ordered_json::to_text(snapshot.get("visibleNodeCount").unwrap())
    ));
    let recent: Vec<String> = snapshot
        .get("recentChanges")
        .and_then(Json::as_array)
        .unwrap_or_default()
        .iter()
        .filter_map(|entry| entry.as_str().map(|entry| entry.trim().to_string()))
        .filter(|entry| !entry.is_empty())
        .take(5)
        .collect();
    if !recent.is_empty() {
        lines.push("recent_changes_in_this_folder (newest first, from git history):".into());
        for entry in recent {
            lines.push(format!("  - {entry}"));
        }
    }
    format!("<screen_context>\n{}\n</screen_context>", lines.join("\n"))
}

/// The vault folders a test made, and the conversation children it must end.
pub(super) fn close(window: &str, conversation: &str) {
    crate::vault_agent_tools::conversations().close(window, conversation);
}
