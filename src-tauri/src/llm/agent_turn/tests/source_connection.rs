//! `connect_project_source` as the turn sends it: a call that names no folder is judged, shown and
//! sent with the one it means, or told to name it, and Apply on its card connects.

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
    connect_turn_and_reply(window, folder, input, answer).0
}

/// The turn, and what the model was told of its call.
fn connect_turn_and_reply(
    window: &str,
    folder: &Path,
    input: &Value,
    answer: GateAnswer,
) -> (Run, String) {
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
    let told = provider.received().pop().expect("a second request").body;
    (run, told)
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
    for (label, input) in [
        ("proposal", json!({"projectSlug": "projects/p"})),
        (
            "preview",
            json!({"projectSlug": "projects/p", "confirm": false}),
        ),
        (
            "write",
            json!({"projectSlug": "projects/p", "confirm": true}),
        ),
    ] {
        let window = format!("connect-unnamed-{label}");
        let code = vault(&window);
        let folder = code.join("notes");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(code.join("package.json"), "{}").unwrap();
        let run = connect_turn(&window, &folder, &input, HOLD);
        assert_eq!(
            server_calls(&folder),
            Vec::<Value>::new(),
            "{label}: the server was asked before the card"
        );
        assert_eq!(
            event(&run, "writeHeld")["args"]["rootPath"],
            json!(confined_files::real_path(&code).unwrap().to_string_lossy()),
            "{label}: the card names the folder it would connect"
        );
        close(&window, "c1");
    }
}

#[test]
fn a_call_whose_folder_is_not_certain_is_told_to_name_it() {
    let elsewhere = vault("connect-uncertain-api");
    let project = |label: &str| {
        let project = vault(&format!("connect-uncertain-{label}"));
        std::fs::create_dir_all(project.join("atlas")).unwrap();
        project
    };
    let respelled = project("respelled");
    bind(
        &respelled.join("atlas"),
        &[("projects/api", elsewhere.as_path())],
    );
    let twice = project("twice");
    bind(
        &twice.join("atlas"),
        &[("api", elsewhere.as_path()), ("api", respelled.as_path())],
    );
    let relative = project("relative");
    bind(&relative.join("atlas"), &[("api", Path::new("../private"))]);
    let damaged = project("damaged");
    std::fs::create_dir_all(damaged.join("atlas/.ontology-atlas")).unwrap();
    std::fs::write(
        damaged.join("atlas/.ontology-atlas/project-sources.json"),
        "{",
    )
    .unwrap();
    let nowhere = vault("connect-uncertain-nowhere");
    for (label, folder) in [
        ("respelled", respelled.join("atlas")),
        ("twice", twice.join("atlas")),
        ("relative", relative.join("atlas")),
        ("damaged", damaged.join("atlas")),
        ("nowhere", nowhere.to_path_buf()),
    ] {
        let window = format!("connect-uncertain-{label}");
        let input = json!({"projectSlug": "api", "confirm": true});
        let (run, told) = connect_turn_and_reply(&window, &folder, &input, APPLY);
        assert!(told.contains("root_path_required"), "{label}: {told}");
        assert_eq!(server_calls(&folder), Vec::<Value>::new(), "{label}");
        assert!(!run.has_event("writeHeld"), "{label}");
        close(&window, "c1");
    }
}

/// The map's own record of which folder each project's code is in.
fn bind(folder: &Path, bindings: &[(&str, &Path)]) {
    let bindings: Vec<Value> = bindings
        .iter()
        .map(|(project, root)| {
            json!({
                "projectSlug": project,
                "sourceId": "source-1",
                "rootPath": root.to_string_lossy(),
                "kind": "folder",
                "boundAt": "2026-12-01T00:00:00.000Z",
                "receipt": null,
            })
        })
        .collect();
    let sidecar = folder.join(".ontology-atlas");
    std::fs::create_dir_all(&sidecar).unwrap();
    std::fs::write(
        sidecar.join("project-sources.json"),
        json!({"contractVersion": 1, "bindings": bindings}).to_string(),
    )
    .unwrap();
}

#[test]
fn a_project_bound_to_another_repository_keeps_it_when_the_call_names_no_folder() {
    let project = vault("connect-bound-shop");
    let folder = project.join("atlas");
    let elsewhere = vault("connect-bound-api");
    bind(&folder, &[("projects/api", &elsewhere)]);
    let input = json!({"projectSlug": "projects/api", "confirm": true});
    let (run, told) = connect_turn_and_reply("connect-bound", &folder, &input, HOLD);
    let bound = json!(elsewhere.to_string_lossy());
    assert_eq!(event(&run, "toolCall")["args"]["rootPath"], bound);
    let card = event(&run, "writeHeld");
    assert_eq!(card["args"]["rootPath"], bound, "the card names the folder");
    assert!(told.contains("waitingForPerson"), "{told}");
    assert!(
        !told.contains(&*elsewhere.to_string_lossy()),
        "the reply for a held call carried the path"
    );
    close("connect-bound", "c1");
}

/// The map names a folder the person never opened; the model has to be able to say what helps.
#[test]
fn a_finalize_refused_for_an_unopened_folder_tells_the_model_what_the_person_must_do() {
    let folder = vault("finalize-unopened");
    bind(&folder, &[("projects/p", Path::new("../private"))]);
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_end",
            "finalize_project_meaning",
            json!({"projectSlug": "projects/p"}),
        )])),
        Reply::ok(&anthropic_text("Refused.")),
    ]);
    let mut run = start(
        "finalize-unopened",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        Arc::new(move |_: &Value| Some(APPLY)),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    let told = provider.received().pop().expect("a second request").body;
    assert!(told.contains("path_outside_opened_folders"), "{told}");
    assert!(told.contains("choose that folder in the app"), "{told}");
    assert!(!told.contains("../private"), "the map's text was passed on");
    close("finalize-unopened", "c1");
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
