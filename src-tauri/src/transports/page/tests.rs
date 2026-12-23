use std::sync::{Arc, LazyLock, Mutex};
use std::thread;

use act_door::{Catalogue, CatalogueBuilder, DuplicateOperation, Failure, PageMint};
use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, Channel, Invoke, InvokeBody, InvokeResponseBody};
use tauri::test::MockRuntime;
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use super::{PageTransport, app_catalogue};
use crate::acp::session::AcpSessions;

mod running_reads;

/// The process has one page mint, so every transport here shares it.
pub(crate) static MINT: LazyLock<Arc<PageMint>> =
    LazyLock::new(|| Arc::new(PageMint::take().expect("no test installs the app's own handler")));

/// Names the catalogue and the command list both hold while a family moves. Only ever falls to none.
const IN_BOTH: [&str; 12] = [
    "work_status_read",
    "work_status_fingerprint",
    "work_status_activity_stamps",
    "work_status_activity",
    "work_status_agent_sessions",
    "work_status_command_line",
    "work_status_file_pulse",
    "work_status_load",
    "work_status_step_trail",
    "work_status_field",
    "work_status_field_names",
    "work_status_field_lights",
];

fn shelf_catalogue(_: &AppHandle<MockRuntime>) -> Result<Catalogue, DuplicateOperation> {
    let mut builder = CatalogueBuilder::default();
    builder.query::<ShelfBook>(Shelf);
    builder.query::<NamedTwice>(Shelf);
    builder.fetch::<ReaderThread>(Shelf);
    builder.build()
}

struct Shelf;

#[derive(Deserialize)]
struct NoInput {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShelfBookInput {
    shelf_position: usize,
}

struct NoBookThere;

impl FailureCode for NoBookThere {
    fn code(&self) -> &'static str {
        "no-book-there"
    }
}

struct ShelfBook;

impl Operation for ShelfBook {
    const NAME: &'static str = "shelf_book";
}

impl Query for ShelfBook {
    type Input = ShelfBookInput;
    type Output = &'static str;
    type Failure = NoBookThere;
}

impl Answers<ShelfBook> for Shelf {
    fn answer(&self, input: ShelfBookInput) -> Result<&'static str, NoBookThere> {
        ["Silas Marner", "Emma"]
            .get(input.shelf_position)
            .copied()
            .ok_or(NoBookThere)
    }
}

struct NamedTwice;

impl Operation for NamedTwice {
    const NAME: &'static str = "named_twice";
}

impl Query for NamedTwice {
    type Input = NoInput;
    type Output = &'static str;
    type Failure = NoBookThere;
}

impl Answers<NamedTwice> for Shelf {
    fn answer(&self, _: NoInput) -> Result<&'static str, NoBookThere> {
        Ok("the catalogue")
    }
}

struct ReaderThread;

impl Operation for ReaderThread {
    const NAME: &'static str = "reader_thread";
}

impl Fetch for ReaderThread {
    type Input = NoInput;
    type Output = String;
    type Failure = NoBookThere;
}

impl Fetches<ReaderThread> for Shelf {
    fn fetch(&self, _: NoInput) -> Result<String, NoBookThere> {
        Ok(this_thread())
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
        crate::vault::read::read_vault_binary_file,
        crate::update_offer::update_required_system_version,
    ]
}

/// What a page got: the reply, then each channel message with the callback and index it came with.
#[derive(Debug, PartialEq)]
struct Received {
    reply: Result<Body, Value>,
    channel: Vec<(CallbackFn, usize, Body)>,
}

#[derive(Debug, PartialEq)]
enum Body {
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

struct Page {
    window: WebviewWindow<MockRuntime>,
    channel: Arc<Mutex<Vec<(CallbackFn, usize, Body)>>>,
    app: tauri::App<MockRuntime>,
}

impl Page {
    fn answered_by(handler: impl Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static) -> Self {
        let channel = Arc::new(Mutex::new(Vec::new()));
        let sent = Arc::clone(&channel);
        let app = tauri::test::mock_builder()
            .channel_interceptor(move |_, callback, index, body| {
                sent.lock()
                    .unwrap()
                    .push((callback, index, body.clone().into()));
                true
            })
            .invoke_handler(handler)
            .manage(AcpSessions::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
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
        let reply = tauri::test::get_ipc_response(
            &self.window,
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
        );
        Received {
            reply: reply.map(Body::from),
            channel: std::mem::take(&mut *self.channel.lock().unwrap()),
        }
    }
}

fn composed() -> Page {
    let transport = PageTransport::new(Arc::clone(&MINT), shelf_catalogue);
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

/// Asked with null, which no input struct decodes from, so a held operation refuses unread.
fn held_by<'a>(catalogue: &Catalogue, names: &[&'a str]) -> Vec<&'a str> {
    let is_held = |name: &&str| {
        !matches!(
            catalogue.dispatch(&MINT.caller(), name, &Value::Null),
            Err(Failure::UnknownOperation)
        )
    };
    names.iter().copied().filter(is_held).collect()
}

#[test]
fn the_apps_catalogue_builds_and_shares_no_name_with_the_command_list() {
    let commands = listed_commands();
    assert!(commands.contains(&"read_vault_binary_file"));
    assert!(commands.len() > 250, "only {} read", commands.len());
    let page = composed();
    let catalogue =
        app_catalogue(page.app.handle()).expect("every operation has a name of its own");
    assert_eq!(
        held_by(&catalogue, &commands),
        IN_BOTH,
        "one name, two answers: take the command off the list, or name it in IN_BOTH"
    );
    let shelf = shelf_catalogue(page.app.handle()).expect("three names, none twice");
    assert_eq!(
        held_by(&shelf, &["named_twice", "no_such_command"]),
        ["named_twice"]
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
        Err(json!("no-book-there"))
    );
    for wrong in [
        InvokeBody::Json(json!({ "shelfPosition": 1, "shelfColour": "green" })),
        InvokeBody::Raw(b"{\"shelfPosition\":1}".to_vec()),
    ] {
        assert_eq!(ask(wrong), Err(json!("invalid-input")));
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
