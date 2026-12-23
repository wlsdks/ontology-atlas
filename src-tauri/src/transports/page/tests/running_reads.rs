use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};
use tauri::ipc::Invoke;
use tauri::test::MockRuntime;

use super::{Body, MINT, Page, Received, held_by, json_text};
use crate::transports::page::{PageTransport, app_catalogue};
use crate::work_status;

fn command_list() -> impl Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![crate::work_status::work_status_agent_sessions]
}

/// Asks the command on its own, then the app's catalogue in front of it, and gives their one reply.
fn both(name: &str, input: &Value) -> Received {
    let plain = Page::answered_by(command_list());
    let catalogue = app_catalogue(plain.app.handle()).expect("no name twice");
    assert_eq!(held_by(&catalogue, &[name]), [name], "not in the catalogue");
    let transport = PageTransport::new(Arc::clone(&MINT), app_catalogue);
    let page = Page::answered_by(transport.before(command_list()));
    let before = plain.invoke(name, input.clone());
    assert_eq!(page.invoke(name, input.clone()), before, "{name} {input}");
    before
}

fn repository() -> tempfile::TempDir {
    let folder = tempfile::tempdir().expect("a folder");
    let git = folder.path().join(".git");
    for name in ["objects", "refs"] {
        std::fs::create_dir_all(git.join(name)).expect("a folder of Git's");
    }
    std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").expect("a HEAD");
    folder
}

fn answer(received: &Received) -> Value {
    let Ok(Body::Json(text)) = &received.reply else {
        panic!("an answer as JSON: {received:?}");
    };
    serde_json::from_str(text).expect("JSON")
}

const NULL: &str = "null";

#[test]
fn the_session_list_is_answered_with_the_app_s_state_as_its_command_does() {
    let folder = repository();
    let name = "work_status_agent_sessions";
    let ask = |root: &Path, more: Value| {
        let mut input = json!({ "repositoryPath": root, "steps": false });
        input
            .as_object_mut()
            .expect("an object")
            .extend(more.as_object().cloned().expect("an object"));
        both(name, &input)
    };
    work_status::start_no_program();
    let read = answer(&ask(folder.path(), json!({})));
    assert!(read["readSerial"].is_u64(), "{read}");
    assert_eq!(read["rows"], json!([]));
    assert_eq!(
        answer(&ask(folder.path(), json!({ "readSerial": null }))),
        read
    );
    let held = answer(&ask(
        folder.path(),
        json!({ "readSerial": read["readSerial"], "unknownArgument": 1 }),
    ));
    assert_eq!(held.get("rows"), None);
    let gone = ask(&folder.path().join("gone"), json!({}));
    assert_eq!(gone.reply, Ok(json_text(NULL)));
}
