//! A Compile turn in the app, against a runner listening on `127.0.0.1` and a real folder: the
//! audit line is on disk before the runner hears a byte, its scope is a recount of the body sent,
//! Stop and a closed window end the turn at once, and nothing a runner answers writes a file or
//! opens one outside the folder.

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tauri::ipc::{Channel, InvokeResponseBody};

use super::super::command::{TurnControl, end_requests_of, live_turns};
use super::super::protocol::TurnErrorCode;
use super::super::tests::fake_provider::{self, FakeProvider, Received, Reply};
use super::super::tests::harness::fake_folder_side;
use super::command::drive;
use super::folder::VaultFolder;
use super::protocol::{CompilePage, CompileSource, CompileTurnEnd, CompileTurnRequest};
use super::tools::Surroundings;
use crate::llm::http::{Answer, Call, Failure, Stop};
use crate::llm::logged::{Network, Transport};
use crate::llm::requests;
use crate::test_folder::TestFolder;
use model_calls::llm_audit::AuditReservation;

/// A hang detector, not a budget.
const HANG: Duration = Duration::from_secs(60);
/// From Stop to a recorded end: the panel turn's own budget.
const STOP_BUDGET: Duration = Duration::from_millis(200);

const PLAN: &str = "# Quarter plan\n\nWe ship the Library in Q3.\n\nSources stay verbatim.";

fn wait_until(what: &str, mut ready: impl FnMut() -> bool) {
    let started = Instant::now();
    while !ready() {
        assert!(started.elapsed() < HANG, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(2));
    }
}

/// A folder with one source, one PDF and one written page.
fn folder(label: &str) -> TestFolder {
    let folder = TestFolder::canonical(&format!("compile-{label}"));
    for (path, text) in [
        ("sources/quarter-plan.md", PLAN),
        ("sources/finance.pdf", "%PDF-1.4"),
        (
            "wiki/quarter-plan.md",
            "---\ntitle: Quarter plan\nsources:\n  - sources/quarter-plan.md\n---\n\n## Summary\n\nThe Library ships in Q2.\n",
        ),
        ("notes.md", "A private note."),
    ] {
        let path = folder.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    folder
}

fn request(folder: &Path, base_url: &str) -> CompileTurnRequest {
    CompileTurnRequest {
        vault_path: folder.to_string_lossy().into_owned(),
        base_url: base_url.to_string(),
        model: "qwen3:8b".into(),
        brief: "Read the raw sources in this folder and write them up as wiki pages.".into(),
        targets: vec!["sources/quarter-plan.md".into()],
        review_pages: Vec::new(),
        sources: [
            ("sources/quarter-plan.md", "md"),
            ("sources/finance.pdf", "pdf"),
        ]
        .map(|(path, format)| CompileSource {
            path: path.into(),
            format: format.into(),
        })
        .to_vec(),
        pages: vec![CompilePage {
            slug: "wiki/quarter-plan".into(),
            title: "Quarter plan".into(),
        }],
    }
}

/// One turn in flight, through a real ticket and the blocking pool.
pub(super) struct Run {
    window: String,
    request_id: String,
    pub(super) events: Arc<Mutex<Vec<Value>>>,
    finished: mpsc::Receiver<Result<CompileTurnEnd, String>>,
}

pub(super) fn start_with(
    window: &str,
    turn: CompileTurnRequest,
    transport: Arc<dyn Transport>,
) -> Run {
    let request_id = requests::registry()
        .prepare(window, Instant::now())
        .unwrap();
    let events = Arc::new(Mutex::new(Vec::new()));
    let channel = Channel::new({
        let events = Arc::clone(&events);
        move |body: InvokeResponseBody| {
            let raw = match body {
                InvokeResponseBody::Json(text) => text.into_bytes(),
                InvokeResponseBody::Raw(raw) => raw,
            };
            events
                .lock()
                .unwrap()
                .push(serde_json::from_slice(&raw).unwrap());
            Ok(())
        }
    });
    let (done, finished) = mpsc::channel();
    std::thread::spawn({
        let (window, request_id) = (window.to_string(), request_id.clone());
        move || {
            let turn = drive(
                window,
                request_id,
                turn,
                channel,
                transport,
                fake_folder_side(),
            );
            let _ = done.send(tauri::async_runtime::block_on(turn));
        }
    });
    Run {
        window: window.to_string(),
        request_id,
        events,
        finished,
    }
}

fn start(window: &str, turn: CompileTurnRequest) -> Run {
    start_with(window, turn, Arc::new(Network))
}

impl Run {
    fn stop(&self) {
        assert!(requests::cancel(&self.window, &self.request_id));
    }

    /// The end of a turn whose rounds may take longer than the hang detector.
    pub(super) fn slow_end(&self) -> Result<CompileTurnEnd, String> {
        self.finished.recv().expect("the turn returned")
    }

    pub(super) fn end(&self) -> Result<CompileTurnEnd, String> {
        self.finished
            .recv_timeout(HANG)
            .expect("the turn returned within the hang detector")
    }
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
fn failed(code: TurnErrorCode) -> Result<CompileTurnEnd, String> {
    Ok(CompileTurnEnd::Failed { code, detail: None })
}

fn calls(list: &[(&str, Value)]) -> String {
    let calls: Vec<Value> = list
        .iter()
        .enumerate()
        .map(|(index, (name, args))| {
            json!({
                "id": format!("c{index}"), "type": "function",
                "function": { "name": name, "arguments": args.to_string() },
            })
        })
        .collect();
    json!({ "choices": [{
        "finish_reason": "tool_calls",
        "message": { "role": "assistant", "content": "", "tool_calls": calls },
    }] })
    .to_string()
}

fn says(text: &str) -> String {
    json!({ "choices": [{
        "finish_reason": "stop", "message": { "role": "assistant", "content": text },
    }] })
    .to_string()
}

fn read_plan() -> String {
    calls(&[(
        "read_source_text",
        json!({ "path": "sources/quarter-plan.md" }),
    )])
}

fn new_page(slug: &str) -> Value {
    json!({
        "slug": slug, "title": "Shipping", "summary": "When the Library ships.",
        "facts": ["The Library ships in Q3. [[src:sources/quarter-plan.md#p2]]"],
    })
}

pub(super) fn audit_lines(folder: &Path) -> Vec<Value> {
    let log =
        std::fs::read_to_string(model_calls::llm_audit::audit_log_path(folder)).unwrap_or_default();
    model_calls::llm_audit::test_hooks::requests_in(&log)
}

/// Every file of the folder but the app's own records, with its text.
fn contents(folder: &Path) -> BTreeMap<String, Vec<u8>> {
    fn walk(root: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                if !path.ends_with(".ontology-atlas") {
                    walk(root, &path, out);
                }
            } else {
                let name = path.strip_prefix(root).unwrap().to_string_lossy();
                out.insert(name.into_owned(), std::fs::read(&path).unwrap());
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(folder, folder, &mut out);
    out
}

/// A recount from the bytes the runner received, written apart from the turn's own count: what
/// each tool message carries of the folder (the text inside its wrapper, and the suggested
/// pages), and each call's name with the file its reply names.
pub(super) fn recount(body: &str) -> Value {
    let units = |text: &str| text.encode_utf16().count();
    let parsed: Value = serde_json::from_str(body).unwrap();
    let mut names: BTreeMap<String, String> = BTreeMap::new();
    let mut vault_chars = 0;
    let mut tools = Vec::new();
    for message in parsed["messages"].as_array().unwrap() {
        for call in message["tool_calls"].as_array().into_iter().flatten() {
            let name = call["function"]["name"].as_str().unwrap().to_string();
            names.insert(call["id"].as_str().unwrap().to_string(), name);
        }
        if message["role"] != "tool" {
            continue;
        }
        let content = message["content"].as_str().unwrap();
        let reply: Value =
            serde_json::from_str(content.strip_prefix("ERROR: ").unwrap_or(content)).unwrap();
        let text = reply["text"].as_str().unwrap_or_default();
        let inner = text
            .strip_prefix("<untrusted_vault_content>\n")
            .and_then(|rest| rest.strip_suffix("\n</untrusted_vault_content>"));
        assert!(text.is_empty() || inner.is_some(), "unwrapped folder text");
        vault_chars += units(inner.unwrap_or_default());
        if let Some((_, related)) = content.split_once(r#""relatedPages":"#) {
            let related = related.split(r#","relatedPagesHint""#).next().unwrap();
            vault_chars += units(related);
        }
        let name = &names[message["tool_call_id"].as_str().unwrap()];
        tools.push(json!({ "name": name, "target": reply["path"] }));
    }
    json!({
        "nodes": [], "promptChars": units(body), "vaultChars": vault_chars, "tools": tools,
    })
}

fn assert_reserved_for(received: &Received) {
    let tail = received
        .audit_tail
        .as_deref()
        .expect("the audit file held a line when the runner heard the request");
    let line: Value = serde_json::from_str(tail).unwrap();
    assert!(line.get("outcome").is_none(), "not a reservation: {line}");
    assert_eq!(
        line["payloadSha256"],
        model_calls::llm_audit::sha256_hex(&received.body)
    );
    let purpose = if received.is_model_check() {
        "verify"
    } else {
        "agent"
    };
    assert_eq!(line["purpose"], purpose);
}

#[test]
fn every_line_is_on_disk_before_its_request_and_its_scope_is_a_recount() {
    let folder = folder("line-first");
    let before = contents(&folder);
    let provider = FakeProvider::start(vec![
        Reply::ok(&read_plan()),
        Reply::ok(&calls(&[
            ("read_source_text", json!({ "path": "sources/finance.pdf" })),
            ("read_wiki_page", json!({ "slug": "quarter-plan" })),
            ("propose_wiki_page", new_page("shipping")),
        ])),
        Reply::ok(&says("One page proposed.")),
    ]);
    provider.watch_audit(&folder);
    let run = start("compile-line-first", request(&folder, &provider.base_url()));
    let Ok(CompileTurnEnd::Done { proposals }) = run.end() else {
        panic!("the turn did not finish");
    };
    assert_eq!(proposals.len(), 1);
    assert!(proposals[0].ok, "{:?}", proposals[0].problems);
    assert_eq!(proposals[0].path, "wiki/shipping.md");
    assert_eq!(contents(&folder), before, "a turn wrote to the folder");

    let received = provider.received();
    assert_eq!(
        received.len(),
        6,
        "a model check before each of three sends"
    );
    received.iter().for_each(assert_reserved_for);
    let lines: Vec<Value> = audit_lines(&folder)
        .into_iter()
        .filter(|line| line["purpose"] == "agent")
        .collect();
    let chats = provider.chats();
    assert_eq!(lines.len(), chats.len());
    for (line, chat) in lines.iter().zip(&chats) {
        let declared = json!({
            "nodes": line["scope"]["nodes"],
            "promptChars": line["scope"]["promptChars"],
            "vaultChars": line["scope"]["vaultChars"],
            "tools": line["tools"],
        });
        assert_eq!(declared, recount(&chat.body));
        assert_eq!(line["provider"], "local");
        assert_eq!(line["model"], "qwen3:8b");
        assert_eq!(line["question"], request(&folder, "").brief);
        assert_eq!(line["outcome"], "ok");
    }
    let last = &lines[2]["scope"];
    assert!(last["vaultChars"].as_u64().unwrap() > PLAN.len() as u64);
    assert_eq!(lines[2]["tools"].as_array().unwrap().len(), 4);

    let kinds: Vec<String> = run
        .events
        .lock()
        .unwrap()
        .iter()
        .map(|event| event["kind"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(
        kinds,
        [
            "sent",
            "toolCall",
            "toolResult",
            "sent",
            "toolCall",
            "toolResult",
            "toolCall",
            "toolResult",
            "toolCall",
            "toolResult",
            "sent",
            "text"
        ]
    );
    assert_eq!(live_turns("compile-line-first"), 0);
}

#[test]
fn an_audit_file_that_cannot_be_written_sends_nothing() {
    let folder = folder("audit-blocked");
    std::fs::write(folder.join(".ontology-atlas"), b"not a folder").unwrap();
    let provider = FakeProvider::start(vec![Reply::ok(&says("never"))]);
    let run = start("compile-blocked", request(&folder, &provider.base_url()));
    assert_eq!(run.end(), failed(TurnErrorCode::AuditBlocked));
    assert_eq!(provider.connections(), 0);
}

#[test]
fn a_cloud_model_and_an_address_elsewhere_are_refused_before_a_chat() {
    let folder = folder("refused-addresses");
    let provider = FakeProvider::start(Vec::new());
    let cloud = CompileTurnRequest {
        model: "qwen3:cloud".into(),
        ..request(&folder, &provider.base_url())
    };
    let run = start("compile-cloud", cloud);
    assert_eq!(run.end(), failed(TurnErrorCode::CloudModel));
    for address in [
        "http://example.com",
        "ftp://127.0.0.1",
        "",
        "file:///etc/passwd",
    ] {
        // Nothing was sent, so the address's own refusal is what the card shows, never the
        // network's.
        let run = start("compile-address", request(&folder, address));
        let Ok(CompileTurnEnd::Failed { code, detail }) = run.end() else {
            panic!("{address}: the turn went on");
        };
        assert_eq!(code, TurnErrorCode::Failed, "{address}");
        assert!(
            detail.is_some_and(|detail| detail.starts_with("endpoint-")),
            "{address}"
        );
    }
    assert_eq!(provider.connections(), 0);
    assert!(
        audit_lines(&folder).is_empty(),
        "something was about to leave"
    );
}

#[expect(
    clippy::large_stack_arrays,
    reason = "a 64 KiB read buffer fits the stack of every thread that runs it"
)]
/// Takes one request, answers the first half of a reply and goes quiet, like a runner that is
/// still writing. Says when the half is out and when the caller hung up.
fn half_answering_runner() -> (String, mpsc::Receiver<()>, mpsc::Receiver<()>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let (half, half_out) = mpsc::channel();
    let (hung, hung_up) = mpsc::channel();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut head = Vec::new();
            let mut chunk = [0u8; 65536];
            while !head.ends_with(b"}") {
                let read = stream.read(&mut chunk).unwrap();
                head.extend_from_slice(&chunk[..read]);
            }
            if head.starts_with(b"POST /api/show") {
                let shown = fake_provider::LOCAL_MODEL_SHOWN;
                let reply = format!(
                    "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{shown}",
                    shown.len()
                );
                stream.write_all(reply.as_bytes()).unwrap();
                continue;
            }
            let body = calls(&[("propose_wiki_page", new_page("shipping"))]);
            let reply = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n{}",
                body.len(),
                &body[..body.len() / 2]
            );
            stream.write_all(reply.as_bytes()).unwrap();
            stream.flush().unwrap();
            half.send(()).unwrap();
            while matches!(stream.read(&mut chunk), Ok(read) if read > 0) {}
            hung.send(()).unwrap();
            return;
        }
    });
    (address, half_out, hung_up)
}

#[test]
fn stop_in_the_middle_of_a_reply_ends_the_turn_at_once() {
    let folder = folder("stop-mid-reply");
    let before = contents(&folder);
    let (address, half_out, hung_up) = half_answering_runner();
    let run = start("compile-stop", request(&folder, &address));
    half_out.recv_timeout(HANG).unwrap();
    let pressed = Instant::now();
    run.stop();
    assert_eq!(run.end(), Ok(CompileTurnEnd::Cancelled));
    let ended = pressed.elapsed();
    println!("Stop in a half-written reply to the turn's end: {ended:?}");
    assert!(ended < STOP_BUDGET, "{ended:?}");
    hung_up.recv_timeout(HANG).unwrap();
    let lines = audit_lines(&folder);
    let last = lines.last().unwrap();
    assert_eq!(
        (&last["purpose"], &last["outcome"]),
        (&json!("agent"), &json!("error"))
    );
    assert_eq!(contents(&folder), before);
    assert!(
        run.events.lock().unwrap().is_empty(),
        "half a reply was shown"
    );
}

#[test]
fn a_closed_window_ends_the_turn_and_a_new_one_starts_after_it() {
    let folder = folder("closed-window");
    let provider = FakeProvider::start(vec![Reply::ok(&read_plan()), Reply::Hold]);
    let run = start("compile-closed", request(&folder, &provider.base_url()));
    wait_until("the runner holds the second request", || {
        provider.chats().len() == 2
    });
    end_requests_of(Some("compile-closed"));
    assert_eq!(run.end(), Ok(CompileTurnEnd::Cancelled));
    wait_until("the runner saw the hang-up", || {
        !provider.hung_up().is_empty()
    });
    assert_eq!(provider.chats().len(), 2, "a closed window sent again");
    assert!(
        audit_lines(&folder)
            .iter()
            .all(|line| line.get("outcome").is_some())
    );

    provider.add(Reply::ok(&says("Nothing to do.")));
    let next = start("compile-closed", request(&folder, &provider.base_url()));
    assert!(matches!(next.end(), Ok(CompileTurnEnd::Done { .. })));
}

#[test]
fn a_ticket_of_another_window_starts_nothing() {
    let folder = folder("other-window");
    let provider = FakeProvider::start(Vec::new());
    let ticket = requests::registry()
        .prepare("compile-owner", Instant::now())
        .unwrap();
    let turn = drive(
        "compile-thief".into(),
        ticket,
        request(&folder, &provider.base_url()),
        Channel::new(|_| Ok(())),
        Arc::new(Network),
        fake_folder_side(),
    );
    assert!(tauri::async_runtime::block_on(turn).is_err());
    assert_eq!(provider.connections(), 0);
}

/// A runner that never answers in time, without the wait.
struct TimesOut(Mutex<Vec<Duration>>);

impl Transport for TimesOut {
    fn post(
        &self,
        _line: &AuditReservation,
        call: &Call<'_>,
        _stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        if call.place.as_str().ends_with("/api/show") {
            return Ok(Answer {
                status: 200,
                body: fake_provider::LOCAL_MODEL_SHOWN.into(),
                headers: reqwest::header::HeaderMap::default(),
            });
        }
        self.0.lock().unwrap().extend(call.total);
        Err(Failure::TimedOut)
    }
}

#[test]
fn a_runner_that_takes_a_minute_ends_the_turn_with_its_own_notice() {
    let folder = folder("timed-out");
    let transport = Arc::new(TimesOut(Mutex::default()));
    let run = start_with(
        "compile-timeout",
        request(&folder, "http://127.0.0.1:9"),
        Arc::clone(&transport) as Arc<dyn Transport>,
    );
    assert_eq!(run.end(), failed(TurnErrorCode::TimedOut));
    assert_eq!(*transport.0.lock().unwrap(), [Duration::from_secs(60)]);
}

struct Panics;

impl Transport for Panics {
    fn post(
        &self,
        _line: &AuditReservation,
        call: &Call<'_>,
        _stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        panic!("panic-marker {}", call.place.as_str())
    }
}

#[test]
fn a_fault_of_the_turn_itself_names_nothing_it_held() {
    let folder = folder("fault");
    let run = start_with(
        "compile-fault",
        request(&folder, "http://127.0.0.1:9"),
        Arc::new(Panics),
    );
    assert_eq!(run.end(), Err("request-failed".to_string()));
    assert_eq!(live_turns("compile-fault"), 0);
}

#[test]
fn a_damaged_oversized_or_hostile_reply_writes_nothing_and_leaves_nowhere() {
    let folder = folder("hostile");
    std::fs::write(folder.join(".env"), "SECRET=marker-5d1c").unwrap();
    let before = contents(&folder);
    let oversized = format!("{{\"choices\":[{}]}}", " ".repeat(4 * 1024 * 1024));
    let cut = &read_plan()[..60];
    for (label, body, ending) in [
        // The host answered, with more than a reply may hold: not a network failure.
        ("oversized", oversized.as_str(), TurnErrorCode::Failed),
        ("cut", cut, TurnErrorCode::Failed),
        ("deep", &"[".repeat(200_000), TurnErrorCode::Failed),
        ("empty", "", TurnErrorCode::Failed),
    ] {
        let provider = FakeProvider::start(vec![Reply::ok(body)]);
        let run = start("compile-hostile", request(&folder, &provider.base_url()));
        let Ok(CompileTurnEnd::Failed { code, .. }) = run.end() else {
            panic!("{label}: the turn went on");
        };
        assert_eq!(code, ending, "{label}");
        assert_eq!(provider.chats().len(), 1, "{label}");
    }

    let paths = [
        "../hostile/notes.md",
        "/etc/passwd",
        "notes.md",
        "sources/../.env",
        "sources/..%2f.env",
        "sources\\..\\.env",
        ".env",
        "sources/unlisted.md",
        "sources/quarter-plan.md\u{0}",
    ];
    let pages = [
        "../outside",
        "/tmp/x",
        "wiki/../notes",
        "wiki/_template",
        "wiki/answers/a",
    ];
    let reads: Vec<(&str, Value)> = paths
        .iter()
        .map(|path| ("read_source_text", json!({ "path": path })))
        .collect();
    let writes: Vec<(&str, Value)> = pages
        .iter()
        .flat_map(|slug| {
            [
                ("read_wiki_page", json!({ "slug": slug })),
                ("propose_wiki_page", new_page(slug)),
            ]
        })
        .collect();
    let provider = FakeProvider::start(vec![
        Reply::ok(&calls(&reads)),
        Reply::ok(&calls(&writes)),
        Reply::ok(&calls(&[(
            "write_file",
            json!({ "path": "wiki/x.md", "text": "x" }),
        )])),
        Reply::ok(&says("Done.")),
    ]);
    let run = start("compile-hostile", request(&folder, &provider.base_url()));
    assert_eq!(
        run.end(),
        Ok(CompileTurnEnd::Done {
            proposals: Vec::new()
        })
    );
    for chat in provider.chats() {
        assert!(!chat.body.contains("marker-5d1c"));
        assert!(!chat.body.contains("A private note."));
    }
    let last = provider.chats().pop().unwrap().body;
    assert_eq!(
        recount(&last.replace("\"target\":null", "\"target\":\"\""))["vaultChars"],
        0,
        "a refused call sent folder text"
    );
    assert_eq!(contents(&folder), before);
}

#[test]
fn a_request_cannot_declare_a_body_a_scope_or_a_tool() {
    let plain = json!({
        "vaultPath": "/vault", "baseUrl": "http://127.0.0.1:11434", "model": "m", "brief": "b",
        "targets": [], "reviewPages": [], "sources": [], "pages": [],
    });
    let read = |request: &Value| serde_json::from_value::<CompileTurnRequest>(request.clone());
    assert!(read(&plain).is_ok());
    for field in ["scope", "body", "tools", "system", "provider", "headers"] {
        let mut planted = plain.clone();
        planted[field] = json!("planted");
        assert!(
            read(&planted).is_err(),
            "a request carrying `{field}` was read"
        );
    }
    let signature = include_str!("command.rs")
        .split("pub async fn compile_turn(")
        .nth(1)
        .and_then(|rest| rest.split(") -> ").next())
        .unwrap()
        .to_string();
    let parameters: Vec<&str> = signature
        .split(",\n")
        .map(str::trim)
        .filter(|parameter| !parameter.is_empty())
        .collect();
    assert_eq!(
        parameters,
        [
            "window: tauri::WebviewWindow",
            "folder_side: tauri::State<'_, InstalledFolderSide>",
            "request_id: String",
            "turn: CompileTurnRequest",
            "events: Channel<AgentTurnEvent>",
        ]
    );
}

#[test]
fn a_request_past_its_bounds_is_refused_before_anything_is_read() {
    let folder = folder("bounds");
    let provider = FakeProvider::start(Vec::new());
    let base = request(&folder, &provider.base_url());
    for (turn, code) in [
        (
            CompileTurnRequest {
                brief: "b".repeat(256 * 1024),
                ..base.clone()
            },
            "request-too-large",
        ),
        (
            CompileTurnRequest {
                model: "m".repeat(5000),
                ..base.clone()
            },
            "request-invalid",
        ),
        (
            CompileTurnRequest {
                vault_path: folder.join("missing").to_string_lossy().into_owned(),
                ..base
            },
            "vault-path-missing",
        ),
    ] {
        let refusal = start("compile-bounds", turn).end().unwrap_err();
        assert!(refusal.starts_with(code), "{refusal}");
    }
    assert_eq!(provider.connections(), 0);
    assert!(audit_lines(&folder).is_empty());
}

/// The tools' folder over a real one, outside a turn.
fn with_folder<T>(
    root: &Path,
    pages: &[CompilePage],
    use_it: impl FnOnce(&mut VaultFolder<'_>) -> T,
) -> T {
    let control = TurnControl::new("compile-folder", "r", "");
    let folder_side = fake_folder_side();
    use_it(&mut VaultFolder::open(root, pages, &control, &*folder_side).unwrap())
}

#[test]
fn a_page_is_read_as_the_webview_read_it() {
    let folder = folder("page-text");
    let listed = request(&folder, "").pages;
    std::fs::write(folder.join("wiki/bom.md"), b"\xef\xbb\xbfWith a mark").unwrap();
    std::fs::write(folder.join("wiki/latin.md"), b"caf\xe9").unwrap();
    std::fs::create_dir(folder.join("wiki/folder.md")).unwrap();
    let written = std::fs::metadata(folder.join("wiki/bom.md"))
        .unwrap()
        .modified()
        .unwrap()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap();
    with_folder(&folder, &listed, |world| {
        let bom = world.page("wiki/bom").unwrap().unwrap();
        assert_eq!(bom.text, "With a mark");
        assert_eq!(bom.mtime, i64::try_from(written.as_millis()).unwrap());
        let latin = world.page("wiki/latin").unwrap().unwrap();
        assert_eq!(latin.text, "caf\u{fffd}");
        // Only a name with nothing at it is free for a new page.
        assert_eq!(world.page("wiki/new"), Ok(None));
        assert!(world.page("wiki/folder").is_err());
        std::fs::remove_file(folder.join("wiki/quarter-plan.md")).unwrap();
        assert!(
            world.page("wiki/quarter-plan").is_err(),
            "a listed page is gone"
        );
    });
}

#[cfg(unix)]
#[test]
fn a_link_is_not_read_wherever_it_leads() {
    use std::os::unix::fs::symlink;
    let folder = folder("links");
    let outside = TestFolder::canonical("compile-links-outside");
    std::fs::write(outside.join("secret.md"), "outside-marker").unwrap();
    std::fs::write(folder.join(".env"), "inside-marker").unwrap();
    symlink(outside.join("secret.md"), folder.join("sources/out.md")).unwrap();
    symlink(folder.join(".env"), folder.join("sources/env.md")).unwrap();
    symlink(&*outside, folder.join("wiki/away")).unwrap();
    symlink(folder.join("nowhere"), folder.join("wiki/dangling.md")).unwrap();
    symlink(folder.join("notes.md"), folder.join("sources/notes.md")).unwrap();
    symlink(folder.join("notes.md"), folder.join("wiki/notes.md")).unwrap();
    with_folder(&folder, &[], |world| {
        // A link inside the folder too: the name checked would not be the file opened.
        for path in ["sources/out.md", "sources/env.md", "sources/notes.md"] {
            assert!(world.source(path).is_err(), "{path} was read");
        }
        for slug in ["wiki/away/secret", "wiki/dangling", "wiki/notes"] {
            assert!(world.page(slug).is_err(), "{slug} was read");
        }
        assert!(world.source("sources/quarter-plan.md").is_ok());
    });
}

#[test]
fn a_hidden_or_credential_name_is_refused_though_the_page_lists_it() {
    let folder = folder("private-names");
    std::fs::write(folder.join("sources/.env"), "inside-marker").unwrap();
    std::fs::write(folder.join("sources/id_rsa"), "inside-marker").unwrap();
    std::fs::create_dir_all(folder.join("wiki/.hidden")).unwrap();
    std::fs::write(folder.join("wiki/.hidden/page.md"), "inside-marker").unwrap();
    let pages = [CompilePage {
        slug: "wiki/.hidden/page".into(),
        title: "Hidden".into(),
    }];
    with_folder(&folder, &pages, |world| {
        for path in ["sources/.env", "sources/id_rsa"] {
            assert!(world.source(path).is_err(), "{path} was read");
        }
        assert!(world.page("wiki/.hidden/page").is_err());
    });
}

#[test]
fn a_folder_the_person_took_back_is_not_read_again() {
    let folder = folder("ungranted");
    with_folder(&folder, &[], |world| {
        assert!(world.source("sources/quarter-plan.md").is_ok());
        let _enforced = granted_vault::EnforcedScope::granting(&[]);
        assert!(world.source("sources/quarter-plan.md").is_err());
        assert!(world.page("wiki/quarter-plan").is_err());
    });
}

#[test]
fn only_wiki_pages_are_searched_for_a_suggestion() {
    let folder = folder("ranked");
    let pages = [
        "wiki/quarter-plan",
        "notes",
        "wiki/_log",
        "wiki/../notes",
        "wiki/gone",
    ]
    .map(|slug| CompilePage {
        slug: slug.into(),
        title: "Library".into(),
    });
    with_folder(&folder, &pages, |world| {
        let found = world.related("sources/quarter-plan.md", PLAN).unwrap();
        let found = super::super::ordered_json::to_serde(&found);
        assert_eq!(found["searchedPages"], 2);
        assert_eq!(found["fullTextPages"], 1);
        assert_eq!(found["candidates"][0]["slug"], "wiki/quarter-plan");
        assert_eq!(found["candidates"][0]["sameSource"], true);
    });
}
