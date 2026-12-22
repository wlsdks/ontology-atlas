//! `connect_project_source` as the turn sends it: a call that names no folder is judged and sent
//! with the opened project's, or waits on the card, and Apply on that card connects.

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};

use super::super::protocol::{GateAnswer, ProviderName};
use super::fake_provider::{FakeProvider, Reply};
use super::harness::{
    Run, anthropic_text, anthropic_tool_use, close, script_server, server_calls, start, turn,
    vault, vendor_deps,
};

/// One turn whose only call connects the code, every write answered with `answer`.
fn connect_turn(window: &str, folder: &Path, input: &Value, answer: GateAnswer) -> Run {
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_bind",
            "connect_project_source",
            input.clone(),
        )])),
        Reply::ok(&anthropic_text("Asked.")),
    ]);
    let mut run = start(
        window,
        turn(ProviderName::Anthropic, folder, "c1", None),
        vendor_deps(provider.address),
        Arc::new(move |_: &Value| Some(answer)),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    run
}

fn event(run: &Run, kind: &str) -> Value {
    run.events()
        .into_iter()
        .find(|event| event["kind"] == kind)
        .unwrap_or_else(|| panic!("no {kind} event"))
}

const HOLD: GateAnswer = GateAnswer::Write {
    apply: false,
    may_preview: false,
};
const PREVIEW: GateAnswer = GateAnswer::Write {
    apply: false,
    may_preview: true,
};
const APPLY: GateAnswer = GateAnswer::Write {
    apply: true,
    may_preview: true,
};

#[test]
fn a_call_that_names_no_folder_is_judged_and_sent_with_the_opened_project() {
    let project = vault("connect-project");
    let folder = project.join("atlas");
    std::fs::create_dir_all(&folder).unwrap();
    let named = json!(project.to_string_lossy());
    for (at, input) in [
        json!({"projectSlug": "projects/p", "confirm": true}),
        json!({"projectSlug": "projects/p", "rootPath": null, "confirm": true}),
    ]
    .iter()
    .enumerate()
    {
        let window = format!("connect-project-{at}");
        let run = connect_turn(&window, &folder, input, APPLY);
        assert_eq!(event(&run, "toolCall")["args"]["rootPath"], named);
        assert_eq!(event(&run, "toolResult")["args"]["rootPath"], named);
        let sent = server_calls(&folder).pop().unwrap();
        assert_eq!(sent["arguments"]["rootPath"], named);
        close(&window, "c1");
    }
}

#[test]
fn a_call_that_names_no_folder_waits_on_the_card_when_no_project_is_open() {
    for (label, input, answer) in [
        ("proposal", json!({"projectSlug": "projects/p"}), PREVIEW),
        (
            "preview",
            json!({"projectSlug": "projects/p", "confirm": false}),
            PREVIEW,
        ),
        (
            "write",
            json!({"projectSlug": "projects/p", "confirm": true}),
            APPLY,
        ),
    ] {
        let window = format!("connect-unnamed-{label}");
        let folder = vault(&window);
        let run = connect_turn(&window, &folder, &input, answer);
        assert_eq!(
            server_calls(&folder),
            Vec::<Value>::new(),
            "{label}: the server was asked before the card"
        );
        assert!(run.has_event("writeHeld"), "{label}");
        close(&window, "c1");
    }
}

fn apply(window: &str, folder: &Path, held_id: &str) -> Result<(), String> {
    crate::vault_agent_tools::conversations()
        .apply_held(
            crate::vault_agent_tools::tests::fake_program,
            window,
            "c1",
            &folder.to_string_lossy(),
            held_id,
        )
        .map(|reply| assert!(!reply.is_error, "{}", reply.text))
}

#[test]
fn apply_confirms_a_held_connection_whatever_the_model_left_out() {
    for (label, input) in [
        (
            "omitted",
            json!({"projectSlug": "projects/p", "rootPath": "/elsewhere"}),
        ),
        (
            "false",
            json!({"projectSlug": "projects/p", "rootPath": "/elsewhere", "confirm": false}),
        ),
    ] {
        let window = format!("connect-confirm-{label}");
        let folder = vault(&window);
        let run = connect_turn(&window, &folder, &input, HOLD);
        let card = event(&run, "writeHeld");
        assert_eq!(card["args"]["confirm"], true, "{label}: the card's call");
        let shown: Value = serde_json::from_str(card["shown"].as_str().unwrap()).unwrap();
        assert_eq!(shown, card["args"], "{label}: the card shows what it sends");
        apply(&window, &folder, &run.held_ids()[0]).unwrap();
        assert_eq!(server_calls(&folder)[0]["arguments"], card["args"]);
        close(&window, "c1");
    }
}

#[test]
fn a_write_the_server_answered_without_writing_is_never_applied() {
    let folder = vault("connect-previewed");
    script_server(
        &folder,
        &json!([{"text": "{\"ok\":true,\"changed\":false,\"confirmed\":false}"}]),
    );
    let input = json!({"projectSlug": "projects/p", "rootPath": "/tmp/project"});
    let run = connect_turn("connect-previewed", &folder, &input, APPLY);
    assert_eq!(event(&run, "toolResult")["applied"], false);
    close("connect-previewed", "c1");
}
