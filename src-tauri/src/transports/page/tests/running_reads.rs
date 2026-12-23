use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tauri::Manager;
use tauri::ipc::Invoke;
use tauri::test::MockRuntime;

use super::{Body, MINT, Page, held_by};
use crate::acp::session::AcpSessions;
use crate::transports::page::{PageTransport, app_catalogue};
use crate::work_status::operations::{
    WorkStatusActivityInput, WorkStatusAgentSessionsInput, WorkStatusLoadInput,
    WorkStatusStepTrailInput,
};
use crate::work_status::{self, start_no_program};

type OptionalArguments = (
    Option<u64>,
    Option<u64>,
    Option<String>,
    Option<Vec<u32>>,
    Option<BTreeMap<u32, i64>>,
);

/// What a command makes of the optional arguments of Running's reads.
#[tauri::command(async)]
fn optional_arguments(
    read_serial: Option<u64>,
    since: Option<u64>,
    base_branch: Option<String>,
    session_pids: Option<Vec<u32>>,
    step_starts_ms: Option<BTreeMap<u32, i64>>,
) -> OptionalArguments {
    (
        read_serial,
        since,
        base_branch,
        session_pids,
        step_starts_ms,
    )
}

fn command_list() -> impl Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        optional_arguments,
        work_status::work_status_read,
        work_status::work_status_fingerprint,
        work_status::work_status_activity_stamps,
        work_status::work_status_activity,
        work_status::work_status_agent_sessions,
        work_status::work_status_command_line,
        work_status::work_status_file_pulse,
        work_status::work_status_load,
        work_status::work_status_step_trail,
        work_status::work_status_field,
        work_status::work_status_field_names,
        work_status::work_status_field_lights,
    ]
}

/// The app's page with the command list alone, and with the catalogue in front of it.
struct Pages {
    commands: Page,
    catalogue: Page,
}

impl Pages {
    fn open() -> Self {
        let transport = PageTransport::new(Arc::clone(&MINT), app_catalogue);
        Self {
            commands: Page::answered_by(command_list()),
            catalogue: Page::answered_by(transport.before(command_list())),
        }
    }

    /// The one reply both give to `input`, as the text the page receives.
    fn text(&self, name: &str, input: &Value) -> String {
        let [before, now] = self.texts(name, input);
        assert_eq!(now, before, "{name} {input}");
        now
    }

    /// The reply of the command, then of the catalogue.
    fn texts(&self, name: &str, input: &Value) -> [String; 2] {
        let catalogue = app_catalogue(self.catalogue.app.handle()).expect("no name twice");
        assert_eq!(held_by(&catalogue, &[name]), [name], "not in the catalogue");
        [&self.commands, &self.catalogue].map(|page| {
            let received = page.invoke(name, input.clone());
            let Ok(Body::Json(text)) = received.reply else {
                panic!("{name} answers JSON: {received:?}");
            };
            text
        })
    }

    fn value(&self, name: &str, input: &Value) -> Value {
        parsed(&self.text(name, input))
    }
}

fn parsed(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

/// A repository with one commit of one file.
fn repository() -> tempfile::TempDir {
    let folder = tempfile::tempdir().expect("a folder");
    std::fs::write(folder.path().join("notes.md"), "one\n").expect("a file");
    let author = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
    for arguments in [
        &["init", "-q", "-b", "main"][..],
        &["add", "notes.md"],
        &[&author[..], &["commit", "-q", "-m", "first"]].concat(),
    ] {
        let ended = Command::new("git")
            .current_dir(folder.path())
            .args(arguments)
            .status()
            .expect("Git starts");
        assert!(ended.success(), "{arguments:?}");
    }
    folder
}

/// `more` with the repository the page asks about.
fn about(root: &Path, more: &Value) -> Value {
    let mut input = json!({ "repositoryPath": root });
    for (name, value) in more.as_object().expect("an object") {
        input[name] = value.clone();
    }
    input
}

const NULL: &str = "null";

#[test]
fn a_snapshot_is_one_answer_and_names_an_agent_started_after_the_catalogue() {
    let folder = repository();
    let pages = Pages::open();
    let ask = |root: &Path| pages.value("work_status_read", &about(root, &json!({})));
    let read = ask(folder.path());
    assert_eq!(read["status"], "ready");
    assert_eq!(read["worktrees"][0]["acpPids"], json!([]));

    let root = crate::verbatim::canonicalize(folder.path()).expect("the folder's real path");
    for page in [&pages.commands, &pages.catalogue] {
        page.app
            .state::<AcpSessions>()
            .insert("acp-1".into(), 4242, root.clone(), std::io::sink())
            .expect("registers");
    }
    assert_eq!(ask(folder.path())["worktrees"][0]["acpPids"], json!([4242]));

    assert_eq!(ask(&folder.path().join("gone"))["status"], "unreadable");
    let plain = tempfile::tempdir().expect("a folder");
    assert_eq!(ask(plain.path())["status"], "not-repository");
}

#[test]
fn a_fingerprint_and_the_activity_stamps_are_one_answer() {
    let folder = repository();
    let pages = Pages::open();
    for name in ["work_status_fingerprint", "work_status_activity_stamps"] {
        let ask = |root: &Path| pages.text(name, &about(root, &json!({})));
        assert_ne!(ask(folder.path()), NULL, "{name}");
        assert_eq!(ask(&folder.path().join("gone")), NULL, "{name}");
    }
}

#[test]
fn a_worktree_s_activity_is_one_answer_but_for_the_moment_it_was_read() {
    let folder = repository();
    let pages = Pages::open();
    let name = "work_status_activity";
    for base in [
        json!({}),
        json!({ "baseBranch": null }),
        json!({ "baseBranch": "main" }),
    ] {
        let mut input = about(folder.path(), &base);
        input["worktreeId"] = json!("main");
        let [before, now] = pages.texts(name, &input).map(|text| {
            let mut read = parsed(&text);
            assert!(read["readAtMs"].take().is_i64(), "{read}");
            read
        });
        assert_eq!(now, before, "{input}");
        assert_eq!(now["commits"].is_null(), base["baseBranch"].is_null());
    }
    let unknown = about(folder.path(), &json!({ "worktreeId": "nowhere" }));
    assert_eq!(pages.text(name, &unknown), NULL);
}

#[test]
fn the_session_list_is_one_answer_that_reaches_the_app_s_state() {
    let folder = repository();
    let pages = Pages::open();
    let ask = |root: &Path, more: Value| {
        let mut input = about(root, &more);
        input["steps"] = json!(false);
        pages.value("work_status_agent_sessions", &input)
    };
    start_no_program();
    let read = ask(folder.path(), json!({}));
    assert!(read["readSerial"].is_u64(), "{read}");
    assert_eq!(read["rows"], json!([]));
    assert_eq!(ask(folder.path(), json!({ "readSerial": null })), read);
    let held = json!({ "readSerial": read["readSerial"], "unknownArgument": 1 });
    assert_eq!(ask(folder.path(), held).get("rows"), None);
    assert_eq!(ask(&folder.path().join("gone"), json!({})), Value::Null);
}

#[test]
fn a_command_line_is_one_answer() {
    let pages = Pages::open();
    let ask = |command| pages.value("work_status_command_line", &json!({ "command": command }));
    let push = ask("cd app && git push origin main");
    assert_eq!(push["push"]["remote"], "origin", "{push}");
    assert_eq!(ask("pnpm vitest run")["line"]["kind"], "test");
    assert_eq!(ask("")["push"], Value::Null);
}

#[test]
fn the_file_pulse_is_one_answer() {
    let folder = repository();
    let pages = Pages::open();
    let ask = |root: &Path| {
        let input = about(root, &json!({ "worktreeIds": ["nowhere"] }));
        pages.value("work_status_file_pulse", &input)
    };
    let read = if cfg!(target_os = "macos") {
        json!({ "worktrees": {} })
    } else {
        Value::Null
    };
    assert_eq!(ask(folder.path()), read);
    assert_eq!(ask(&folder.path().join("gone")), Value::Null);
}

/// Switched off, so no test samples the computer it runs on: `contract_samples` holds a sample.
#[test]
fn load_is_one_answer() {
    let folder = repository();
    let pages = Pages::open();
    work_status::work_status_set_load(false);
    let ask = |root: &Path, more: Value| pages.value("work_status_load", &about(root, &more));
    let read = if cfg!(target_os = "macos") {
        Value::Null
    } else {
        json!({ "kind": "unknown", "why": "no-source" })
    };
    for more in [
        json!({}),
        json!({ "sessionPids": null, "stepStartsMs": null }),
        json!({ "sessionPids": [7], "stepStartsMs": { "7": 1 } }),
    ] {
        assert_eq!(ask(folder.path(), more), read);
    }
    assert_eq!(ask(&folder.path().join("gone"), json!({})), Value::Null);
}

#[test]
fn the_step_trail_is_one_answer() {
    let folder = repository();
    let pages = Pages::open();
    for since in [json!({}), json!({ "since": null }), json!({ "since": 7 })] {
        let input = about(folder.path(), &since);
        assert_eq!(pages.text("work_status_step_trail", &input), NULL);
    }
}

#[test]
fn the_field_its_names_and_its_lights_are_one_answer() {
    let folder = repository();
    let pages = Pages::open();
    let ask = |name: &str, more: Value| pages.value(name, &about(folder.path(), &more));
    let size = json!({ "worktreeIds": ["main"], "width": 640, "height": 480 });
    let field = ask("work_status_field", size);
    assert_eq!(field["files"], 1, "{field}");
    let generation = &field["generation"];

    let names = |generation: &Value| {
        ask(
            "work_status_field_names",
            json!({ "generation": generation, "dot": 0 }),
        )
    };
    assert_eq!(names(generation), json!(["notes.md"]));
    assert_eq!(names(&json!(999)), Value::Null);

    for since in [json!({}), json!({ "since": null }), json!({ "since": 0 })] {
        let mut more = since;
        more["generation"] = generation.clone();
        let lights = ask("work_status_field_lights", more);
        assert_eq!(&lights["generation"], generation, "{lights}");
    }
}

fn decoded<Input: DeserializeOwned>(sent: &Value) -> Result<Input, serde_json::Error> {
    let required = json!({ "repositoryPath": "/repo", "steps": true, "worktreeId": "main" });
    let mut input = required;
    for (name, value) in sent.as_object().expect("an object") {
        input[name] = value.clone();
    }
    serde_json::from_value(input)
}

fn fetch_arguments(sent: &Value) -> Result<OptionalArguments, serde_json::Error> {
    let load = decoded::<WorkStatusLoadInput>(sent)?;
    Ok((
        decoded::<WorkStatusAgentSessionsInput>(sent)?.read_serial,
        decoded::<WorkStatusStepTrailInput>(sent)?.since,
        decoded::<WorkStatusActivityInput>(sent)?.base_branch,
        load.session_pids,
        load.step_starts_ms
            .map(|starts| starts.into_iter().collect()),
    ))
}

#[test]
fn a_fetch_takes_an_optional_argument_as_a_command_does() {
    let page = Page::answered_by(command_list());
    for (sent, is_taken) in [
        (json!({}), true),
        (
            json!({
                "readSerial": null, "since": null, "baseBranch": null,
                "sessionPids": null, "stepStartsMs": null,
            }),
            true,
        ),
        (
            json!({
                "readSerial": 3, "since": 0, "baseBranch": "main",
                "sessionPids": [7, 8], "stepStartsMs": { "7": 1_766_400_000_000_i64, "8": -1 },
            }),
            true,
        ),
        (json!({ "sessionPids": [], "stepStartsMs": {} }), true),
        (json!({ "unknownArgument": 1 }), true),
        (json!({ "readSerial": 1.5 }), false),
        (json!({ "since": -1 }), false),
        (json!({ "baseBranch": 1 }), false),
        (json!({ "sessionPids": [-1] }), false),
        (json!({ "stepStartsMs": { "seven": 1 } }), false),
    ] {
        let by_command = page.invoke("optional_arguments", sent.clone()).reply.ok();
        let by_fetch = fetch_arguments(&sent)
            .ok()
            .map(|taken| Body::Json(serde_json::to_string(&taken).expect("writes")));
        assert_eq!(by_fetch.is_some(), is_taken, "{sent}");
        assert_eq!(by_fetch, by_command, "{sent}");
    }
}
