use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use std::thread;
use std::time::Duration;

use act_door::{Catalogue, CatalogueBuilder, Door, PageMint};
use atlas_contract::{
    Answers, Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Query,
    lists_codes, wire,
};
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, Channel, Invoke, InvokeBody, InvokeResponse, InvokeResponseBody};
use tauri::test::MockRuntime;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use super::{PageTransport, catalogue_of};
use crate::acp::session::AcpSessions;

pub(crate) mod acts;
mod streams;

/// The process has one page mint, so every transport here shares it.
pub(crate) static MINT: LazyLock<Arc<PageMint>> =
    LazyLock::new(|| Arc::new(PageMint::take().expect("no test installs the app's own handler")));

fn register_shelf(_: &AppHandle<MockRuntime>, catalogue: &mut CatalogueBuilder) {
    catalogue.query::<ShelfBook>(Shelf);
    catalogue.query::<NamedTwice>(Shelf);
    catalogue.fetch::<ReaderThread>(Shelf);
    catalogue.fetch::<BrokenThread>(Shelf);
    catalogue.fetch::<ShelfOnADeadMount>(Shelf);
}

struct Shelf;

#[wire(input)]
struct NoInput {}

#[wire(input)]
struct ShelfBookInput {
    shelf_position: u8,
}

struct NoBookThere;

#[lists_codes]
impl FailureCode for NoBookThere {
    fn code(&self) -> &'static str {
        "no-book-there"
    }

    fn class(&self) -> FailureClass {
        FailureClass::Changed
    }
}

struct ShelfBook;

impl Operation for ShelfBook {
    const NAME: &'static str = "shelf_book";
    const SUMMARY: &'static str = "The title at one place of the shelf.";
}

impl Query for ShelfBook {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = ShelfBookInput;
    type Output = String;
    type Failure = NoBookThere;
}

impl Answers<ShelfBook> for Shelf {
    fn answer(&self, input: ShelfBookInput) -> Result<String, NoBookThere> {
        ["Silas Marner", "Emma"]
            .get(usize::from(input.shelf_position))
            .map(ToString::to_string)
            .ok_or(NoBookThere)
    }
}

struct NamedTwice;

impl Operation for NamedTwice {
    const NAME: &'static str = "named_twice";
    const SUMMARY: &'static str = "Who answered.";
}

impl Query for NamedTwice {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = NoInput;
    type Output = String;
    type Failure = NoBookThere;
}

impl Answers<NamedTwice> for Shelf {
    fn answer(&self, _: NoInput) -> Result<String, NoBookThere> {
        Ok("the catalogue".to_string())
    }
}

struct ReaderThread;

impl Operation for ReaderThread {
    const NAME: &'static str = "reader_thread";
    const SUMMARY: &'static str = "The thread a fetch reads on.";
}

impl Fetch for ReaderThread {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = NoInput;
    type Output = String;
    type Failure = NoBookThere;
}

impl Fetches<ReaderThread> for Shelf {
    fn fetch(&self, _: NoInput, _: &Budget) -> Result<String, Halt<NoBookThere>> {
        Ok(this_thread())
    }
}

struct BrokenThread;

impl Operation for BrokenThread {
    const NAME: &'static str = "broken_thread";
    const SUMMARY: &'static str = "Nothing: it panics.";
}

impl Fetch for BrokenThread {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = NoInput;
    type Output = String;
    type Failure = NoBookThere;
}

impl Fetches<BrokenThread> for Shelf {
    fn fetch(&self, _: NoInput, _: &Budget) -> Result<String, Halt<NoBookThere>> {
        panic!("the reader stopped")
    }
}

/// A folder on a mount that answers nobody until the test opens it.
struct ShelfOnADeadMount;

static MOUNT_OPENS: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());
static HELD_BY_THE_MOUNT: AtomicUsize = AtomicUsize::new(0);

fn open_the_mount() {
    *MOUNT_OPENS.0.lock().unwrap() = true;
    MOUNT_OPENS.1.notify_all();
}

impl Operation for ShelfOnADeadMount {
    const NAME: &'static str = "shelf_on_a_dead_mount";
    const SUMMARY: &'static str = "Nothing until the mount answers.";
}

impl Fetch for ShelfOnADeadMount {
    const DEADLINE: Duration = Duration::from_millis(50);
    type Input = NoInput;
    type Output = bool;
    type Failure = NoBookThere;
}

impl Fetches<ShelfOnADeadMount> for Shelf {
    fn fetch(&self, _: NoInput, _: &Budget) -> Result<bool, Halt<NoBookThere>> {
        HELD_BY_THE_MOUNT.fetch_add(1, SeqCst);
        let closed = MOUNT_OPENS.0.lock().unwrap();
        drop(MOUNT_OPENS.1.wait_while(closed, |open| !*open).unwrap());
        Ok(true)
    }
}

fn this_thread() -> String {
    format!("{:?}", thread::current().id())
}

#[tauri::command(async)]
fn named_twice() -> &'static str {
    "the command list"
}

/// The app's own commands with a channel take its real window, which the mock runtime has not.
#[tauri::command]
async fn count_on_a_channel(up_to: u8, on_count: Channel<u8>) -> Result<String, String> {
    for count in 1..=up_to {
        on_count.send(count).map_err(|error| error.to_string())?;
    }
    Ok(format!("counted to {up_to}"))
}

fn command_list() -> impl Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        count_on_a_channel,
        named_twice,
        crate::vault::read_vault_binary_file,
        crate::app_shell::update_offer::update_required_system_version,
    ]
}

/// What a page got: the reply, then each channel message with the callback and index it came with.
#[derive(Debug, PartialEq)]
pub(crate) struct Received {
    pub reply: Result<Body, Value>,
    channel: Vec<(CallbackFn, usize, Body)>,
}

#[derive(Debug, PartialEq)]
pub(crate) enum Body {
    Json(String),
    Raw(Vec<u8>),
}

impl From<InvokeResponseBody> for Body {
    fn from(body: InvokeResponseBody) -> Self {
        match body {
            InvokeResponseBody::Json(text) => Self::Json(text),
            InvokeResponseBody::Raw(bytes) => Self::Raw(bytes),
        }
    }
}

/// A failure as its fixtures say it: every one names its own ask, which no fixture can know.
fn without_its_request(mut refusal: Value) -> Value {
    if refusal.get("code").is_some() {
        let request = refusal
            .as_object_mut()
            .and_then(|told| told.remove("requestId"));
        let is_one = request.as_ref().and_then(Value::as_str);
        assert!(
            is_one.is_some_and(|request| uuid::Uuid::parse_str(request).is_ok()),
            "[R-ERR-4] this reply has no request id: take it from the Ask: {refusal}"
        );
    }
    refusal
}

/// What came over every channel, and a wake for whoever waits for more.
type Heard = (Mutex<Vec<(CallbackFn, usize, Body)>>, Condvar);

pub(crate) struct Page {
    window: WebviewWindow<MockRuntime>,
    channel: Arc<Heard>,
    app: tauri::App<MockRuntime>,
}

impl Page {
    fn answered_by(handler: impl Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static) -> Self {
        Self::through(Door::default(), handler)
    }

    fn through(
        door: Door,
        handler: impl Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static,
    ) -> Self {
        let channel = Arc::new(Heard::default());
        let sent = Arc::clone(&channel);
        let app = tauri::test::mock_builder()
            .channel_interceptor(move |_, callback, index, body| {
                let message = (callback, index, body.clone().into());
                sent.0.lock().unwrap().push(message);
                sent.1.notify_all();
                true
            })
            .invoke_handler(handler)
            .manage(AcpSessions::default())
            .manage(started_work::StartedWork::new(
                crate::STARTED_WORK,
                terminal_host::Terminals::default(),
                agent_accounts::Accounts::default(),
                terminal_host::SignIns::default(),
            ))
            .manage(crate::projects_folder())
            .manage(door)
            .manage(acts::Labels::default())
            .manage(super::PageStreams::default())
            .manage(streams::Shelves::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        app.manage(crate::needs_of_running(app.handle()));
        let window = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
            .build()
            .unwrap();
        Self {
            window,
            channel,
            app,
        }
    }

    fn invoke(&self, name: &str, body: impl Into<InvokeBody>) -> Received {
        let reply = self.send(name, body).recv().expect("the call was answered");
        Received {
            reply: match reply {
                InvokeResponse::Ok(body) => Ok(body.into()),
                InvokeResponse::Err(refusal) => Err(without_its_request(refusal.0)),
            },
            channel: std::mem::take(&mut *self.channel.0.lock().unwrap()),
        }
    }

    /// Sends the call and leaves its reply to come.
    fn send(&self, name: &str, body: impl Into<InvokeBody>) -> Receiver<InvokeResponse> {
        let (reply, replied) = mpsc::sync_channel(1);
        self.window.as_ref().clone().on_message(
            tauri::webview::InvokeRequest {
                cmd: name.into(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: if cfg!(windows) {
                    "http://tauri.localhost"
                } else {
                    "tauri://localhost"
                }
                .parse()
                .unwrap(),
                body: body.into(),
                headers: reqwest::header::HeaderMap::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            },
            Box::new(move |_, _, answer, _, _| {
                let _ = reply.send(answer);
            }),
        );
        replied
    }
}

fn composed() -> Page {
    let transport = PageTransport::new(Arc::clone(&MINT), register_shelf);
    Page::answered_by(transport.before(command_list()))
}

fn json_text(text: &str) -> Body {
    Body::Json(text.into())
}

#[test]
fn fall_through_commands_answer_byte_for_byte_through_the_composed_handler() {
    let vault = tempfile::tempdir().unwrap();
    let picture: Vec<u8> = (0..=u8::MAX).collect();
    std::fs::write(vault.path().join("picture.png"), &picture).unwrap();
    let file = |name: &str| json!({ "rootPath": vault.path(), "relativePath": name });

    let plain = Page::answered_by(command_list());
    let composed = composed();
    let both = |name: &str, body: InvokeBody| {
        let before = plain.invoke(name, body.clone());
        assert_eq!(composed.invoke(name, body), before, "{name}");
        before
    };

    let counted = both(
        "count_on_a_channel",
        json!({ "upTo": 2, "onCount": "__CHANNEL__:7" }).into(),
    );
    assert_eq!(counted.reply, Ok(json_text("\"counted to 2\"")));
    assert_eq!(
        counted.channel,
        [
            (CallbackFn(7), 0, json_text("1")),
            (CallbackFn(7), 1, json_text("2")),
        ]
    );

    let read = both("read_vault_binary_file", file("picture.png").into());
    let Ok(Body::Raw(bytes)) = read.reply else {
        panic!("the file comes as raw bytes: {read:?}");
    };
    assert!(bytes.ends_with(&picture));
    assert!(
        both("read_vault_binary_file", file("gone.png").into())
            .reply
            .is_err()
    );

    let not_async = both(
        "update_required_system_version",
        json!({ "release": {} }).into(),
    );
    assert_eq!(not_async.reply, Ok(json_text("null")));

    for (name, body) in [
        ("count_on_a_channel", json!({ "upTo": 2 }).into()),
        (
            "count_on_a_channel",
            json!({ "upTo": 256, "onCount": "__CHANNEL__:7" }).into(),
        ),
        ("read_vault_binary_file", json!({ "rootPath": 7 }).into()),
        (
            "update_required_system_version",
            InvokeBody::Json(Value::Null),
        ),
        ("update_required_system_version", InvokeBody::Raw(picture)),
    ] {
        let refused = both(name, body).reply.unwrap_err().to_string();
        assert!(
            refused.contains(&format!("for command `{name}`")),
            "{refused}"
        );
    }

    let unknown = both("no_such_command", json!({}).into());
    assert_eq!(
        unknown.reply,
        Err(json!("Command no_such_command not found"))
    );
}

/// The names of `generate_handler!` in the app's root.
fn listed_commands() -> Vec<&'static str> {
    include_str!("../../lib.rs")
        .split("tauri::generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split("])").next())
        .expect("the command list")
        .split(',')
        .filter_map(|path| path.trim().rsplit("::").next())
        .filter(|name| !name.is_empty())
        .collect()
}

fn names_of(catalogue: &Catalogue) -> Vec<&'static str> {
    let mut names: Vec<_> = catalogue.names().collect();
    names.sort_unstable();
    names
}

/// The names of the generated maps, by which the page may call. Nothing stands behind one the
/// catalogue lost: the page would read `Command … not found`.
fn names_the_page_may_call() -> Vec<String> {
    let page = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src");
    let in_folder = |folder: &str| {
        std::fs::read_dir(page.join(folder))
            .expect("a folder of the page")
            .map(|entry| entry.expect("an entry").path())
    };
    let of_features = in_folder("features").map(|folder| folder.join("contract.ts"));
    let mut names: Vec<_> = in_folder("shared/contract")
        .filter(|file| file.extension().is_some_and(|ending| ending == "ts"))
        .chain(of_features.filter(|file| file.is_file()))
        .flat_map(|file| {
            let text = std::fs::read_to_string(&file).expect("a generated file is text");
            text.lines()
                .filter_map(|line| line.trim_start().split_once(": { kind: '"))
                .map(|(name, _)| name.to_string())
                .collect::<Vec<_>>()
        })
        .collect();
    names.sort_unstable();
    names
}

#[test]
fn the_apps_catalogue_builds_and_shares_no_name_with_the_command_list() {
    let commands = listed_commands();
    assert!(commands.contains(&"read_vault_binary_file"));
    assert!(commands.len() > 250, "only {} read", commands.len());
    let page = composed();
    let catalogue = catalogue_of(page.app.handle(), crate::register_operations)
        .expect("every operation has a name of its own");
    let operations = names_of(&catalogue);
    let callable = names_the_page_may_call();
    assert!(!callable.is_empty(), "no name read from the contract");
    assert_eq!(
        operations, callable,
        "the app's catalogue and src/shared/contract/ differ: call the domain's `register` in lib.rs, or list the feature in features.rs"
    );
    let in_both: Vec<_> = commands
        .iter()
        .filter(|name| operations.contains(name))
        .collect();
    assert!(in_both.is_empty(), "take {in_both:?} off the command list");
    let shelf = catalogue_of(page.app.handle(), register_shelf).expect("no name twice");
    assert_eq!(
        names_of(&shelf),
        [
            "broken_thread",
            "named_twice",
            "reader_thread",
            "shelf_book",
            "shelf_on_a_dead_mount",
        ]
    );
}

#[test]
fn a_catalogue_operation_answers_before_a_command_of_the_same_name() {
    assert_eq!(
        composed().invoke("named_twice", json!({})).reply,
        Ok(json_text("\"the catalogue\""))
    );
}

#[test]
fn an_operation_without_input_takes_the_empty_object_the_page_sends_for_no_arguments() {
    let page = composed();
    for name in ["named_twice", "reader_thread"] {
        let reply = page.invoke(name, json!({})).reply;
        assert!(reply.is_ok(), "{name}: {reply:?}");
    }
}

#[test]
fn a_query_answers_its_value_and_refuses_with_its_code() {
    let page = composed();
    let ask = |body: InvokeBody| page.invoke("shelf_book", body).reply;
    assert_eq!(
        ask(json!({ "shelfPosition": 1 }).into()),
        Ok(json_text("\"Emma\""))
    );
    assert_eq!(
        ask(json!({ "shelfPosition": 9 }).into()),
        Err(json!({ "code": "no-book-there", "class": "changed", "retry": { "kind": "never" } }))
    );
    for wrong in [
        InvokeBody::Json(json!({ "shelfPosition": 1, "shelfColour": "green" })),
        InvokeBody::Json(json!({ "shelfPosition": "a secret" })),
        InvokeBody::Json(json!({})),
        InvokeBody::Json(json!(null)),
        InvokeBody::Raw(b"{\"shelfPosition\":1}".to_vec()),
        InvokeBody::Raw(b"{\"shelfPosition\":".to_vec()),
    ] {
        let refused = ask(wrong);
        assert_eq!(
            refused,
            Err(
                json!({ "code": "invalid-input", "class": "invalid", "retry": { "kind": "never" } })
            ),
            "[R-VAL-1] a transport hands every input on as it came"
        );
    }
}

#[test]
fn a_fetch_reads_off_the_thread_that_took_the_call() {
    let reply = composed().invoke("reader_thread", json!({})).reply;
    let Ok(Body::Json(reader)) = reply else {
        panic!("the fetch answers: {reply:?}");
    };
    assert_ne!(reader, serde_json::to_string(&this_thread()).unwrap());
}

#[test]
fn a_read_that_never_returns_fails_on_time_and_every_other_read_still_answers() {
    let page = composed();
    let asks: Vec<_> = (0..40)
        .map(|_| page.send("shelf_on_a_dead_mount", json!({})))
        .collect();
    for ask in asks {
        let Ok(InvokeResponse::Err(refusal)) = ask.recv_timeout(Duration::from_secs(5)) else {
            panic!("[C5] the page was left waiting for a read that never returns");
        };
        assert_eq!(
            without_its_request(refusal.0),
            json!({ "code": "deadline-passed", "class": "not-now", "retry": { "kind": "after", "afterMs": 60_000 } })
        );
    }
    assert_eq!(HELD_BY_THE_MOUNT.load(SeqCst), 2);
    assert!(page.invoke("reader_thread", json!({})).reply.is_ok());
    open_the_mount();
}

/// The app's log lines of this test program.
pub(crate) struct AppLog(pub(crate) Mutex<Vec<String>>);

pub(crate) static APP_LOG: AppLog = AppLog(Mutex::new(Vec::new()));

impl log::Log for AppLog {
    fn enabled(&self, _: &log::Metadata<'_>) -> bool {
        true
    }

    fn log(&self, record: &log::Record<'_>) {
        let line = format!("{} {}", record.level(), record.args());
        self.0.lock().unwrap().push(line);
    }

    fn flush(&self) {}
}

/// Every line of an ask names it.
fn without_the_request_of(line: &str) -> String {
    let (before, rest) = line
        .split_once(" (request ")
        .expect("[R-OBS-4] no request id");
    let (request, after) = rest.split_once(')').expect("an id in brackets");
    assert!(uuid::Uuid::parse_str(request).is_ok(), "{line}");
    format!("{before}{after}")
}

/// A failure streak is one warning until the operation answers again, and a development build is told
/// how long each fetch took.
#[test]
fn the_log_names_an_operation_with_its_code_or_its_time_and_never_what_was_sent() {
    log::set_logger(&APP_LOG).expect("no other test keeps a log");
    log::set_max_level(log::LevelFilter::Debug);
    let page = composed();
    for (name, input) in [
        ("shelf_book", json!({ "shelfPosition": 9 })),
        ("shelf_book", json!({ "shelfPosition": 9 })),
        ("shelf_book", json!({ "shelfPosition": "a secret" })),
        ("shelf_book", json!({ "shelfPosition": 9 })),
        ("broken_thread", json!({})),
        ("broken_thread", json!({})),
        ("shelf_book", json!({ "shelfPosition": 1 })),
        ("shelf_book", json!({ "shelfPosition": 9 })),
        ("no_such_command", json!({})),
    ] {
        let _ = page.invoke(name, input);
    }
    let lines = std::mem::take(&mut *APP_LOG.0.lock().unwrap());
    let of = |word: &str| -> Vec<_> {
        let lines = lines.iter().map(|line| without_the_request_of(line));
        lines.filter(|line| line.contains(word)).collect()
    };
    assert_eq!(
        of(" failed: "),
        [
            "WARN operation shelf_book failed: no-book-there",
            "DEBUG operation shelf_book failed: no-book-there",
            "WARN operation shelf_book failed: invalid-input",
            "DEBUG operation shelf_book failed: no-book-there",
            "ERROR operation broken_thread failed: atlas-defect",
            "DEBUG operation broken_thread failed: atlas-defect",
            "WARN operation shelf_book failed: no-book-there",
        ]
    );
    let ids: std::collections::HashSet<_> = (lines.iter())
        .filter(|line| line.contains(" failed: "))
        .map(|line| line.split_once("(request ").expect("[R-OBS-4]").1)
        .collect();
    assert_eq!(ids.len(), 7, "[R-OBS-4] each ask has its own id: {lines:?}");
    let timed = of("operation broken_thread took ");
    assert_eq!(timed.len(), 2, "{lines:?}");
    for line in timed {
        let took_ms = line
            .strip_prefix("DEBUG operation broken_thread took ")
            .and_then(|rest| rest.strip_suffix(" ms"));
        assert!(
            took_ms.is_some_and(|ms| ms.parse::<u64>().is_ok()),
            "{line}"
        );
    }
    assert!(of("a secret").is_empty(), "{lines:?}");
}
