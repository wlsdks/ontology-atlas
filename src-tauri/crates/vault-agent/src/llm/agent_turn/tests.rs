//! The agent turn in the app (criterion 7 of `docs/specs/2026-11-29-app-logic-in-rust.md`):
//! the audit line is on disk before a provider hears a byte, the scope is Rust's own count, Stop,
//! a reload and a closed window end the turn, no tool reply or key reaches the panel, and a held
//! write is applied by its id only. Every turn runs against a provider listening on `127.0.0.1`
//! and the fake MCP child of `vault_agent_tools/tests.rs`.

mod door_scan;
mod failures;
pub(super) mod fake_provider;
pub(super) mod harness;
mod source_connection;

use serde_json::{Value, json};
use turn_judge::Asking;

use super::protocol::{AgentTurnRequest, ProviderName};
use fake_provider::{FakeProvider, Received, Reply};
use harness::{
    KEY_MARKER, Recorded, anthropic_text, anthropic_tool_use, ask_before_every_write, audit_lines,
    close, local_deps, never_answer, script_server, server_calls, start, turn, vault, vendor_deps,
    wait_until,
};

/// The audit line a request found as the last line on disk when it arrived.
fn line_on_arrival(received: &Received) -> Value {
    let tail = received
        .audit_tail
        .as_deref()
        .expect("the audit file held a line when the provider heard the request");
    serde_json::from_str(tail).unwrap()
}

fn assert_reserved_for(received: &Received) {
    let line = line_on_arrival(received);
    assert!(
        line.get("outcome").is_none(),
        "the line on disk is still the reservation: {line}"
    );
    assert_eq!(
        line["payloadSha256"],
        model_calls::llm_audit::sha256_hex(&received.body),
        "the line on disk is the line of the body that arrived ({})",
        received.path
    );
    let purpose = if received.is_model_check() {
        "verify"
    } else {
        "agent"
    };
    assert_eq!(line["purpose"], purpose);
}

#[test]
fn the_line_is_on_disk_before_the_provider_hears_the_request() {
    // A local turn over the loopback model, its model check included.
    let recorded = Recorded::named("local", "tool-call-and-citation");
    let folder = vault("line-first-local");
    script_server(&folder, &recorded.server_replies());
    let provider = FakeProvider::start(recorded.answers().iter().map(|a| Reply::ok(a)).collect());
    provider.watch_audit(&folder);
    let mut run = start(
        "line-first-local",
        recorded.request(&folder, "c1", Some(provider.base_url())),
        local_deps(),
        ask_before_every_write(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    let received = provider.received();
    assert_eq!(received.len(), 4, "a model check before each of two sends");
    for request in &received {
        assert_reserved_for(request);
    }
    close("line-first-local", "c1");

    // A vendor turn: its key header reaches the provider, after the line.
    let recorded = Recorded::named("anthropic", "tool-call-and-citation");
    let folder = vault("line-first-vendor");
    script_server(&folder, &recorded.server_replies());
    let provider = FakeProvider::start(recorded.answers().iter().map(|a| Reply::ok(a)).collect());
    provider.watch_audit(&folder);
    let mut run = start(
        "line-first-vendor",
        recorded.request(&folder, "c1", None),
        vendor_deps(provider.address),
        ask_before_every_write(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    let received = provider.received();
    assert_eq!(received.len(), 2);
    for request in &received {
        assert_reserved_for(request);
        assert_eq!(request.header("x-api-key"), Some(KEY_MARKER));
    }
    close("line-first-vendor", "c1");
}

#[test]
fn an_audit_file_that_cannot_be_written_sends_nothing() {
    for (label, provider_name) in [
        ("blocked-local", ProviderName::Local),
        ("blocked-vendor", ProviderName::Anthropic),
    ] {
        let folder = vault(label);
        std::fs::write(folder.join(".ontology-atlas"), b"not a folder").unwrap();
        let provider = FakeProvider::start(vec![Reply::ok(&anthropic_text("never sent"))]);
        let (base_url, deps) = match provider_name {
            ProviderName::Local => (Some(provider.base_url()), local_deps()),
            _ => (None, vendor_deps(provider.address)),
        };
        let mut run = start(
            label,
            turn(provider_name, &folder, "c1", base_url),
            deps,
            never_answer(),
        );
        let last = run.ends_with();
        assert_eq!(last["kind"], "error", "{label}");
        assert_eq!(last["code"], "audit-blocked", "{label}");
        assert_eq!(
            provider.connections(),
            0,
            "{label}: a connection was opened"
        );
    }
}

/// A recount from the bytes the provider received, written apart from the runner's count: the
/// body's length; each tool message the server answered (wrapped as untrusted content), its
/// length and the slugs it names; each tool call's name and the target its arguments name.
fn recount(body: &str) -> Value {
    let units = |text: &str| text.encode_utf16().count();
    let parsed: Value = serde_json::from_str(body).unwrap();
    let mut nodes: Vec<String> = Vec::new();
    let mut vault_chars = 0;
    let mut tools = Vec::new();
    for message in parsed["messages"].as_array().unwrap() {
        if message["role"] == "tool" {
            let content = message["content"].as_str().unwrap();
            let Some(inner) = content
                .strip_prefix("<untrusted_vault_content>\n")
                .and_then(|rest| rest.strip_suffix("\n</untrusted_vault_content>"))
            else {
                continue;
            };
            vault_chars += units(content);
            let reply: Value = serde_json::from_str(inner).unwrap();
            collect_slugs(&reply, &mut nodes);
        }
        for call in message["tool_calls"].as_array().into_iter().flatten() {
            let args: Value =
                serde_json::from_str(call["function"]["arguments"].as_str().unwrap()).unwrap();
            let target = ["slug", "path", "from", "projectSlug", "id"]
                .iter()
                .find_map(|key| args[key].as_str().map(str::to_string))
                .or_else(|| {
                    ["slugs", "concepts", "relations"].iter().find_map(|key| {
                        args[key]
                            .as_array()
                            .map(|items| format!("{} {key}", items.len()))
                    })
                })
                .unwrap_or_default();
            tools.push(json!({"name": call["function"]["name"], "target": target}));
        }
    }
    json!({
        "nodes": nodes,
        "promptChars": units(body),
        "vaultChars": vault_chars,
        "tools": tools,
    })
}

fn collect_slugs(value: &Value, slugs: &mut Vec<String>) {
    match value {
        Value::Object(entries) => {
            // `serde_json` sorts keys, so read `slug` first to keep the reply's own order.
            if let Some(Value::String(slug)) = entries.get("slug")
                && !slugs.contains(slug)
            {
                slugs.push(slug.clone());
            }
            for (key, item) in entries {
                if key != "slug" {
                    collect_slugs(item, slugs);
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|item| collect_slugs(item, slugs)),
        _ => {}
    }
}

#[test]
fn each_line_scope_equals_a_recount_of_the_body_the_provider_received() {
    let recorded = Recorded::named("local", "tool-call-and-citation");
    let folder = vault("recount");
    script_server(&folder, &recorded.server_replies());
    let provider = FakeProvider::start(recorded.answers().iter().map(|a| Reply::ok(a)).collect());
    let mut run = start(
        "recount",
        recorded.request(&folder, "c1", Some(provider.base_url())),
        local_deps(),
        ask_before_every_write(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    let agent_lines: Vec<Value> = audit_lines(&folder)
        .into_iter()
        .filter(|line| line["purpose"] == "agent")
        .collect();
    let chats = provider.chats();
    assert_eq!(agent_lines.len(), chats.len());
    assert_eq!(chats.len(), 2);
    for (line, chat) in agent_lines.iter().zip(&chats) {
        let counted = recount(&chat.body);
        let declared = json!({
            "nodes": line["scope"]["nodes"],
            "promptChars": line["scope"]["promptChars"],
            "vaultChars": line["scope"]["vaultChars"],
            "tools": line["tools"],
        });
        assert_eq!(declared, counted);
        assert_eq!(
            line["payloadSha256"],
            model_calls::llm_audit::sha256_hex(&chat.body)
        );
    }
    assert_ne!(
        agent_lines[1]["scope"]["vaultChars"], 0,
        "the second send carried a reply"
    );
    close("recount", "c1");
}

#[test]
fn the_request_cannot_declare_a_scope() {
    let request = json!({
        "conversationId": "c1",
        "vaultPath": "/vault",
        "provider": "anthropic",
        "baseUrl": null,
        "model": null,
        "system": "s",
        "question": "q",
        "screenContextBlock": "",
        "construction": false
    });
    assert!(serde_json::from_value::<super::protocol::AgentTurnRequest>(request.clone()).is_ok());
    for (field, planted) in [
        (
            "scope",
            json!({"nodes": [], "promptChars": 0, "vaultChars": 0, "tools": []}),
        ),
        ("vaultChars", json!(0)),
        ("tools", json!([])),
        ("body", json!("{}")),
        ("key", json!(KEY_MARKER)),
        ("apiKey", json!(KEY_MARKER)),
        ("headers", json!({"x-api-key": KEY_MARKER})),
    ] {
        let mut planted_request = request.clone();
        planted_request[field] = planted;
        let refused = serde_json::from_value::<super::protocol::AgentTurnRequest>(planted_request);
        assert!(refused.is_err(), "a request carrying `{field}` was read");
    }
    // The command takes the window, the app's folder side, its ticket, the request and the channel,
    // and nothing else
    // the WebView could fill.
    let source = include_str!("command.rs");
    let signature = source
        .split("pub async fn agent_turn(")
        .nth(1)
        .and_then(|rest| rest.split(") -> ").next())
        .unwrap();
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
            "turn: AgentTurnRequest",
            "events: Channel<AgentTurnEvent>",
        ]
    );
}

#[test]
fn a_gate_never_answered_runs_no_tool() {
    let folder = vault("unanswered");
    let provider = FakeProvider::start(vec![Reply::ok(&anthropic_tool_use(&[(
        "toolu_add",
        "add_concepts",
        json!({"concepts": [{"slug": "elements/x", "kind": "element", "title": "X"}]}),
    )]))]);
    let run = start(
        "unanswered",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    wait_until("the write gate asked", || run.has_event("settingAsked"));
    // An answer to another question, or from another window, is refused and answers nothing.
    assert!(!super::command::answer_gate(
        "unanswered",
        &run.request_id,
        2,
        Asking::ByTheRule
    ));
    assert!(!super::command::answer_gate(
        "another-window",
        &run.request_id,
        1,
        Asking::ByTheRule
    ));
    let mut run = run;
    run.stop();
    assert_eq!(run.ends_with()["kind"], "cancelled");
    assert!(server_calls(&folder).is_empty(), "a tool ran unanswered");
    assert_eq!(provider.chats().len(), 1);
    close("unanswered", "c1");
}

/// Two writes; the panel answers the questions with `answers`, then with the last one.
fn two_writes(window: &str, answers: &'static [Asking]) -> (usize, Vec<Value>) {
    let folder = vault(window);
    let write = |id: &'static str, slug: &str| {
        let row = json!({"slug": slug, "kind": "element", "title": "X"});
        Reply::ok(&anthropic_tool_use(&[(
            id,
            "add_concepts",
            json!({"concepts": [row]}),
        )]))
    };
    let provider = FakeProvider::start(vec![
        write("toolu_one", "elements/one"),
        write("toolu_two", "elements/two"),
        Reply::ok(&anthropic_text("Written.")),
    ]);
    let mut run = start(
        window,
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        std::sync::Arc::new(|event: &Value| {
            let at = usize::try_from(event["question"].as_u64()?).ok()? - 1;
            answers.get(at).or_else(|| answers.last()).copied()
        }),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    close(window, "c1");
    (server_calls(&folder).len(), run.events())
}

#[test]
fn a_turn_writes_without_a_card_while_the_setting_allows_it() {
    let (written, events) = two_writes("by-the-rule", &[Asking::ByTheRule]);
    assert_eq!(written, 2);
    assert!(events.iter().all(|event| event["kind"] != "writeHeld"));
    assert_eq!(events[0]["kind"], "undoOpened");
    assert_eq!(events[0]["unavailable"], Value::Null);
}

#[test]
fn a_switch_turned_on_mid_turn_holds_from_the_next_write_on() {
    let (written, events) = two_writes(
        "switched-mid-turn",
        &[Asking::ByTheRule, Asking::ByTheRule, Asking::EveryWrite],
    );
    assert_eq!(written, 1, "the write after the switch went without a card");
    let waits = events.iter().find(|event| event["kind"] == "writeWaits");
    let waits = waits.expect("the second write waits");
    assert_eq!(waits["callId"], "toolu_two");
    assert_eq!(waits["because"], "ask-every-write");
    assert_eq!(waits["files"], json!(["elements/two.md"]));
}

#[test]
fn a_page_that_never_says_whether_it_asks_costs_a_card_and_no_hang() {
    let folder = vault("silent-page");
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_add",
            "add_concepts",
            json!({"concepts": [{"slug": "elements/x", "kind": "element", "title": "X"}]}),
        )])),
        Reply::ok(&anthropic_text("It waits on your card.")),
    ]);
    let deps = super::command::Deps {
        answer_within: std::time::Duration::from_millis(50),
        ..vendor_deps(provider.address)
    };
    let mut run = start(
        "silent-page",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        deps,
        never_answer(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    assert!(server_calls(&folder).is_empty(), "silence applied a write");
    assert_eq!(run.held_ids().len(), 1);
    assert!(
        !super::command::answer_gate("silent-page", &run.request_id, 1, Asking::ByTheRule),
        "an answer that came too late was taken"
    );
    close("silent-page", "c1");
}

#[test]
fn the_only_way_to_the_network_takes_a_reservation() {
    let files = door_scan::production_files();
    assert!(files.iter().any(|(name, _)| name == "provider/openai.rs"));
    assert_eq!(door_scan::second_doors(&files), Vec::<String>::new());

    let logged = door_scan::logged_file();
    assert_eq!(door_scan::unlogged_sends(&logged), Vec::<String>::new());
    for door in [
        "fn unlogged(call: &Call<'_>) { let _ = http::send(call, Stop::Never, None); }",
        "fn direct(line: &AuditReservation, call: &Call<'_>) { let _ = Transport::post(&Network, line, call, Stop::Never); }",
    ] {
        let found = door_scan::unlogged_sends(&format!("{logged}\n{door}\n"));
        assert!(!found.is_empty(), "the scan missed {door}");
    }

    // Planted: a send from the runner, a send in outbound.rs, and a post with no line.
    let planted = |file: &str, from: &str, to: &str| {
        let mut planted = files.clone();
        let entry = planted.iter_mut().find(|(name, _)| name == file).unwrap();
        assert!(entry.1.contains(from), "{file} has no {from}");
        entry.1 = entry.1.replacen(from, to, 1);
        door_scan::second_doors(&planted)
    };
    assert!(!planted(
        "rounds.rs",
        "pub(crate) trait Outbound {",
        "fn leak(call: &Call) { let _ = http::send(call, Stop::Never, None); }\npub(crate) trait Outbound {"
    )
    .is_empty());
    assert!(!planted(
        "outbound.rs",
        "/// The turn's sends",
        "fn unlogged(call: &Call<'_>) { let _ = http::send(call, Stop::Never, None); }\n/// The turn's sends"
    )
    .is_empty());
    assert!(!planted(
        "outbound.rs",
        "        let mut stopped = self.control.arm_send();\n        let sent = send_logged(",
        "        let _ = self.transport.post(todo!(), &call, Stop::Never);\n        let mut stopped = self.control.arm_send();\n        let sent = send_logged("
    )
    .is_empty());
    assert!(
        !planted(
            "server_tools.rs",
            "use serde_json::Value;",
            "use serde_json::Value;\nuse reqwest::Client;"
        )
        .is_empty()
    );

    // Planted: a model check with no line, the client module under another name, and a parent
    // module that would reach both.
    let anchor = "pub(crate) trait Outbound {";
    for door in [
        "fn check(url: &str) { let _ = crate::llm::chat::send_chat(url, \"{}\"); }",
        "use super::super::http as wire;",
        "use crate::llm::{chat::chat_with, verify};",
        "use crate::llm as up;",
        "use model_calls::http as wire;",
        "use model_calls::{logged::Network, verify};",
        "fn key() { let _ = ::model_calls::secrets::read_secret(\"openai\"); }",
        "use ::model_calls::{logged::Network, verify};",
        "use model_calls as wire;",
        "use {model_calls as wire};",
        "use model_calls::{self as wire};",
        "use granted_vault::GrantedVault;",
        "use git_calls as runs;",
        "extern crate model_calls;",
        "use super::super::{self as llm_tree};",
    ] {
        let found = planted("rounds.rs", anchor, &format!("{door}\n{anchor}"));
        assert!(!found.is_empty(), "the scan missed {door}");
    }
    for door in [
        "fn direct(call: &Call) { let _ = Network.post(todo!(), call, Stop::Never); }",
        "fn direct(call: &Call) { let _ = Transport::post(&Network, todo!(), call, Stop::Never); }",
    ] {
        let found = planted(
            "command.rs",
            "/// What a turn needs",
            &format!("{door}\n/// What a turn needs"),
        );
        assert!(!found.is_empty(), "the scan missed {door}");
    }
    let found = planted(
        "outbound.rs",
        "/// The turn's sends",
        "fn direct(line: &AuditReservation, call: &Call<'_>) { let _ = Transport::post(&Network, line, call, Stop::Never); }\n/// The turn's sends",
    );
    assert!(
        !found.is_empty(),
        "the scan missed a post outside send_logged"
    );
    let nested = planted(
        "provider/openai.rs",
        "use super::super::ordered_json",
        "use super::super::super::http::Call as Wire;\nuse super::super::ordered_json",
    );
    assert_eq!(nested, ["provider/openai.rs names crate::llm::http::Call"]);
}

#[test]
fn the_door_scan_reads_the_paths_the_files_name() {
    let source = "use super::rounds::{Echo, Outbound as Out};\n\
                  use crate::llm::http::{self, Call};\n\
                  pub(in crate::llm) fn f() { model_calls::secrets::read_secret(\"x\"); }\n\
                  // use crate::llm::chat::send_chat;\n";
    assert_eq!(
        door_scan::named_paths("outbound.rs", source),
        [
            "crate::llm::agent_turn::rounds::Echo",
            "crate::llm::agent_turn::rounds::Outbound",
            "crate::llm::http",
            "crate::llm::http::Call",
            "model_calls::secrets::read_secret",
        ]
    );
    assert_eq!(
        door_scan::named_paths(
            "provider/local.rs",
            "use super::super::tool_branches::read;"
        ),
        ["crate::llm::agent_turn::tool_branches::read"]
    );
    assert_eq!(
        door_scan::named_paths("rounds.rs", "use model_calls::{http::Call, logged};"),
        ["model_calls::http::Call", "model_calls::logged"]
    );
}

/// The product budget for Stop (criterion 7): the end recorded within 200 ms of the press.
const STOP_BUDGET: std::time::Duration = std::time::Duration::from_millis(200);

fn last_line_is_an_end(folder: &std::path::Path) -> bool {
    let text =
        std::fs::read_to_string(model_calls::llm_audit::audit_log_path(folder)).unwrap_or_default();
    text.ends_with('\n')
        && text
            .lines()
            .last()
            .and_then(|line| serde_json::from_str::<Value>(line).ok())
            .is_some_and(|line| line.get("closes").is_some())
}

#[test]
fn stop_during_a_send_records_its_end_within_200_ms() {
    let folder = vault("stop-send");
    let provider = FakeProvider::start(vec![Reply::Hold]);
    let mut run = start(
        "stop-send",
        turn(
            ProviderName::Local,
            &folder,
            "c1",
            Some(provider.base_url()),
        ),
        local_deps(),
        never_answer(),
    );
    wait_until("the provider holds the request", || {
        provider.chats().len() == 1
    });
    let pressed = std::time::Instant::now();
    run.stop();
    wait_until("the end is recorded", || last_line_is_an_end(&folder));
    let recorded = pressed.elapsed();
    println!("Stop to a recorded end: {recorded:?}");
    assert!(recorded < STOP_BUDGET, "{recorded:?}");
    assert_eq!(run.ends_with()["kind"], "cancelled");
    let lines = audit_lines(&folder);
    let agent = lines.last().unwrap();
    assert_eq!(agent["purpose"], "agent");
    assert_eq!(agent["outcome"], "error");
    assert_eq!(agent["httpStatus"], Value::Null);
    wait_until("the provider saw the hang-up", || {
        !provider.hung_up().is_empty()
    });
    assert_eq!(provider.chats().len(), 1);
}

#[test]
fn stop_while_a_gate_waits_sends_nothing() {
    let folder = vault("stop-gate");
    let provider = FakeProvider::start(vec![Reply::ok(&anthropic_tool_use(&[(
        "toolu_add",
        "add_concepts",
        json!({"concepts": [{"slug": "elements/x", "kind": "element", "title": "X"}]}),
    )]))]);
    let mut run = start(
        "stop-gate",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    wait_until("the write gate asked", || run.has_event("settingAsked"));
    let pressed = std::time::Instant::now();
    run.stop();
    wait_until("the turn ended", || run.has_event("cancelled"));
    let ended = pressed.elapsed();
    println!("Stop at a gate to the last event: {ended:?}");
    assert!(ended < STOP_BUDGET, "{ended:?}");
    assert_eq!(run.ends_with()["kind"], "cancelled");
    assert!(server_calls(&folder).is_empty());
    assert_eq!(provider.chats().len(), 1, "nothing was sent after Stop");
    assert!(!run.has_event("toolResult"));
    run.assert_kept_private(&[]);
    close("stop-gate", "c1");
}

const REPLY_MARKER: &str = "reply-marker-3a9e41 the server said this";

#[test]
fn stop_during_a_tool_call_does_not_send_its_reply() {
    let folder = vault("stop-tool");
    script_server(
        &folder,
        &json!([{"text": format!("{{\"concepts\":[{{\"slug\":\"elements/a\",\"body\":\"{REPLY_MARKER}\"}}]}}"), "holdMs": 1500}]),
    );
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_read",
            "get_concepts",
            json!({"slugs": ["elements/a"]}),
        )])),
        Reply::ok(&anthropic_text("never asked")),
    ]);
    let mut run = start(
        "stop-tool",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        ask_before_every_write(),
    );
    wait_until("the call reached the server", || {
        server_calls(&folder).len() == 1
    });
    run.stop();
    assert_eq!(run.ends_with()["kind"], "cancelled");
    let kinds = run.kinds();
    let row = kinds.iter().position(|kind| kind == "toolResult");
    assert!(
        row.is_some(),
        "the finished call still shows its row: {kinds:?}"
    );
    assert_eq!(provider.chats().len(), 1, "the reply was not sent on");
    assert!(
        provider
            .received()
            .iter()
            .all(|request| !request.body.contains(REPLY_MARKER))
    );
    run.assert_kept_private(&[REPLY_MARKER]);
    close("stop-tool", "c1");
}

#[test]
fn a_closed_window_sends_nothing_more() {
    let folder = vault("closed-window");
    let provider = FakeProvider::start(vec![Reply::Hold, Reply::ok(&anthropic_text("never"))]);
    let mut run = start(
        "closed-window",
        turn(
            ProviderName::Local,
            &folder,
            "c1",
            Some(provider.base_url()),
        ),
        local_deps(),
        never_answer(),
    );
    wait_until("the provider holds the request", || {
        provider.chats().len() == 1
    });
    super::command::end_requests_of(Some("closed-window"));
    assert_eq!(run.ends_with()["kind"], "cancelled");
    assert!(last_line_is_an_end(&folder));
    wait_until("the provider saw the hang-up", || {
        !provider.hung_up().is_empty()
    });
    assert_eq!(
        provider.chats().len(),
        1,
        "a closed window sent another request"
    );
    assert_eq!(run.kinds().last().map(String::as_str), Some("cancelled"));
}

#[test]
fn a_reload_cancels_only_that_windows_requests() {
    let write = || {
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_add",
            "add_concepts",
            json!({"concepts": [{"slug": "elements/x", "kind": "element", "title": "X"}]}),
        )]))
    };
    let folder_a = vault("reload-a");
    let folder_b = vault("reload-b");
    let provider_a = FakeProvider::start(vec![write()]);
    let provider_b = FakeProvider::start(vec![write(), Reply::ok(&anthropic_text("Held."))]);
    let mut run_a = start(
        "reload-a",
        turn(ProviderName::Anthropic, &folder_a, "c1", None),
        vendor_deps(provider_a.address),
        never_answer(),
    );
    let mut run_b = start(
        "reload-b",
        turn(ProviderName::Anthropic, &folder_b, "c1", None),
        vendor_deps(provider_b.address),
        never_answer(),
    );
    // Another request of the reloading window, as a source briefing holds one: its page is gone.
    let registry = crate::llm::requests::registry();
    let briefing = registry
        .prepare("reload-a", std::time::Instant::now())
        .unwrap();
    let mut briefing = registry.claim("reload-a", &briefing).unwrap();
    wait_until("both gates asked", || {
        run_a.has_event("settingAsked") && run_b.has_event("settingAsked")
    });

    super::command::end_requests_of(Some("reload-a"));

    assert_eq!(run_a.ends_with()["kind"], "cancelled");
    assert_eq!(
        briefing.receiver.try_recv(),
        Ok(()),
        "the reload left the window's other request running"
    );
    // The other window's turn still waits on its gate and goes on when answered.
    assert!(super::command::answer_gate(
        "reload-b",
        &run_b.request_id,
        1,
        Asking::EveryWrite
    ));
    assert_eq!(run_b.ends_with()["kind"], "done");
    close("reload-b", "c1");
}

#[test]
fn a_turn_started_right_after_stop_is_not_audit_blocked() {
    let folder = vault("stop-then-send");
    let provider = FakeProvider::start(vec![
        Reply::Hold,
        Reply::ok(&anthropic_text("Second answer.")),
        Reply::Hold,
        Reply::ok(&anthropic_text("Third answer.")),
    ]);
    // The same conversation, and then a new one on the same vault, as after Clear.
    for (stopped, next) in [("c1", "c1"), ("c2", "c3")] {
        let mut first = start(
            "stop-then-send",
            turn(ProviderName::Anthropic, &folder, stopped, None),
            vendor_deps(provider.address),
            never_answer(),
        );
        let sent = provider.chats().len();
        wait_until("the provider holds the request", || {
            provider.chats().len() == sent + 1
        });
        first.stop();
        let mut second = start(
            "stop-then-send",
            turn(ProviderName::Anthropic, &folder, next, None),
            vendor_deps(provider.address),
            never_answer(),
        );
        assert_eq!(first.ends_with()["kind"], "cancelled");
        let last = second.ends_with();
        assert_eq!(last["kind"], "done", "{:?}", second.events());
        assert!(!second.carried().contains("audit-blocked"));
    }
    let outcomes: Vec<Value> = audit_lines(&folder)
        .iter()
        .map(|line| line["outcome"].clone())
        .collect();
    assert_eq!(
        outcomes,
        [json!("error"), json!("ok"), json!("error"), json!("ok")]
    );
}

#[test]
fn a_second_turn_of_a_running_conversation_is_refused() {
    let folder = vault("second-turn");
    let provider = FakeProvider::start(vec![Reply::ok(&anthropic_tool_use(&[(
        "toolu_add",
        "add_concepts",
        json!({"concepts": [{"slug": "elements/x", "kind": "element", "title": "X"}]}),
    )]))]);
    let mut first = start(
        "second-turn",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    wait_until("the first turn waits on its gate", || {
        first.has_event("settingAsked")
    });
    let mut second = start(
        "second-turn",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    let (refused, last) = second.finish();
    assert_eq!(refused.unwrap_err(), "agent-turn-running");
    assert!(last.is_none(), "a refused turn sent an event");
    first.stop();
    assert_eq!(first.ends_with()["kind"], "cancelled");
}

const PREVIEW_MARKER: &str = "preview-marker-5c2b would bind this folder";

#[test]
fn no_event_carries_a_tool_reply_or_the_key() {
    let folder = vault("private");
    script_server(
        &folder,
        &json!([
            {"text": format!("{{\"concepts\":[{{\"slug\":\"elements/a\",\"body\":\"{REPLY_MARKER}\"}}]}}")},
            {"text": format!("{{\"ok\":true,\"preview\":true,\"message\":\"{PREVIEW_MARKER}\"}}")}
        ]),
    );
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[
            (
                "toolu_read",
                "get_concepts",
                json!({"slugs": ["elements/a"]}),
            ),
            (
                "toolu_bind",
                "connect_project_source",
                json!({"projectSlug": "projects/p", "rootPath": folder.to_string_lossy()}),
            ),
        ])),
        Reply::ok(&anthropic_text(
            "It reads [[elements/a]].\n\nNEXT: Open [[elements/a]].",
        )),
    ]);
    provider.watch_audit(&folder);
    let mut run = start(
        "private",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        ask_before_every_write(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    run.assert_kept_private(&[REPLY_MARKER]);
    let previews: Vec<Value> = run
        .events()
        .into_iter()
        .filter(|event| event.to_string().contains(PREVIEW_MARKER))
        .collect();
    assert_eq!(previews.len(), 1, "the preview is shown once, on its card");
    assert_eq!(previews[0]["kind"], "writeHeld");
    assert_eq!(previews[0]["shownKind"], "preview");
    // The slug read crosses as a source; the reply it came in does not.
    assert!(
        run.events()
            .iter()
            .any(|event| event["kind"] == "text" && event["sources"] == json!(["elements/a"]))
    );
    let audit = std::fs::read_to_string(model_calls::llm_audit::audit_log_path(&folder)).unwrap();
    assert!(
        !audit.contains(KEY_MARKER),
        "the key reached the audit line"
    );
    let chats = provider.chats();
    assert!(
        chats[1].body.contains(REPLY_MARKER),
        "the reply went to the model"
    );
    assert!(chats.iter().all(|chat| !chat.body.contains(PREVIEW_MARKER)));
    close("private", "c1");

    // A vendor that repeats the key in an error answered with 200: its sentence is dropped.
    let folder = vault("private-echo");
    let echoed = json!({
        "type": "error",
        "error": {"type": "authentication_error", "message": format!("bad key {KEY_MARKER}")}
    });
    let provider = FakeProvider::start(vec![Reply::ok(&echoed.to_string())]);
    let mut run = start(
        "private-echo",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    let last = run.ends_with();
    assert_eq!(last["kind"], "error");
    assert_eq!(last["code"], "failed");
    assert_eq!(last["detail"], Value::Null);
    run.assert_kept_private(&[]);
}

fn held_write_turn(window: &str, folder: &std::path::Path, input: &Value) -> harness::Run {
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_add",
            "add_concepts",
            input.clone(),
        )])),
        Reply::ok(&anthropic_text("It waits on your card.")),
    ]);
    let mut run = start(
        window,
        turn(ProviderName::Anthropic, folder, "c1", None),
        vendor_deps(provider.address),
        ask_before_every_write(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    run
}

#[test]
fn apply_sends_exactly_the_held_arguments() {
    let folder = vault("apply-held");
    let input = json!({"concepts": [{
        "slug": "elements/held",
        "kind": "element",
        "title": "보류된 쓰기",
        "weight": 12.5,
        "tags": ["b", "a"]
    }]});
    let run = held_write_turn("apply-held", &folder, &input);
    let held = run.held_ids();
    assert_eq!(held.len(), 1);
    let card = run
        .events()
        .into_iter()
        .find(|event| event["kind"] == "writeHeld")
        .unwrap();
    assert_eq!(card["args"], input);
    assert!(
        server_calls(&folder).is_empty(),
        "nothing was written before Apply"
    );

    let conversations = crate::vault_agent_tools::conversations();
    let vault_path = folder.to_string_lossy().into_owned();
    let apply = |window: &str, held_id: &str| {
        conversations.apply_held(
            crate::vault_agent_tools::tests::fake_program,
            window,
            "c1",
            &vault_path,
            held_id,
        )
    };
    assert_eq!(
        apply("another-window", &held[0]).unwrap_err(),
        "held-write-unknown",
        "another window cannot apply this card"
    );
    let applied = crate::vault_agent_tools::applied_reply(apply("apply-held", &held[0]).unwrap());
    assert!(!applied.is_error);
    assert_eq!(
        applied.text, "",
        "a written reply does not cross to the panel"
    );
    let calls = server_calls(&folder);
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0]["name"], "add_concepts");
    assert_eq!(
        calls[0]["arguments"], input,
        "the server got the model's own arguments"
    );
    assert_eq!(
        apply("apply-held", &held[0]).unwrap_err(),
        "held-write-unknown",
        "an applied write cannot be applied again"
    );
    assert_eq!(server_calls(&folder).len(), 1);
    close("apply-held", "c1");
}

#[test]
fn a_held_write_is_forgotten_when_the_next_turn_starts() {
    let folder = vault("held-forgotten");
    let input =
        json!({"concepts": [{"slug": "elements/held", "kind": "element", "title": "Held"}]});
    let first = held_write_turn("held-forgotten", &folder, &input);
    let held = first.held_ids();
    assert_eq!(held.len(), 1);
    let provider = FakeProvider::start(vec![Reply::ok(&anthropic_text("A new question."))]);
    let mut next = start(
        "held-forgotten",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    assert_eq!(next.ends_with()["kind"], "done");
    let refused = crate::vault_agent_tools::conversations().apply_held(
        crate::vault_agent_tools::tests::fake_program,
        "held-forgotten",
        "c1",
        &folder.to_string_lossy(),
        &held[0],
    );
    assert_eq!(refused.unwrap_err(), "held-write-unknown");
    assert!(server_calls(&folder).is_empty());
    close("held-forgotten", "c1");
}

const AUDIT_LINES: &str = "audit-lines.json";
const AUDIT_LINES_ABOUT: &str = "The audit lines of typescript/turns.json's tool-call-and-citation, for local over a loopback model and for anthropic, as the Rust runner writes them (agent_turn/tests.rs): the lines the WebView's loop wrote for the same sends while it composed them. `at` and `durationMs` are dropped and the loopback model's address is <loopback>. Written with ATLAS_WRITE_AGENT_TURN_GOLDENS=1; compared without it.";

/// A line without what differs between runs: no clock, and no port of this test's provider.
fn comparable(line: &Value, provider: &FakeProvider) -> Value {
    let mut line = line.clone();
    let entries = line.as_object_mut().unwrap();
    entries.remove("at");
    entries.remove("durationMs");
    if let Some(Value::String(host)) = entries.get_mut("host") {
        *host = host.replace(&provider.address.to_string(), "<loopback>");
    }
    line
}

#[test]
fn the_recorded_turn_writes_the_lines_the_webview_loop_wrote() {
    let mut cases = Vec::new();
    for provider_name in ["local", "anthropic"] {
        let recorded = Recorded::named(provider_name, "tool-call-and-citation");
        let provider = FakeProvider::start(Vec::new());
        let local = provider_name == "local";
        let base_url = provider.base_url();

        let window = format!("runner-{provider_name}");
        let ran = vault(&window);
        script_server(&ran, &recorded.server_replies());
        for answer in recorded.answers() {
            provider.add(Reply::ok(&answer));
        }
        let (request, deps) = if local {
            (recorded.request(&ran, "c1", Some(base_url)), local_deps())
        } else {
            (
                recorded.request(&ran, "c1", None),
                vendor_deps(provider.address),
            )
        };
        let mut run = start(&window, request, deps, ask_before_every_write());
        assert_eq!(run.ends_with()["kind"], "done");
        close(&window, "c1");

        let lines = audit_lines(&ran);
        let declared: Vec<Value> = lines
            .iter()
            .filter(|line| line["purpose"] == "agent")
            .map(|line| {
                let mut scope = line["scope"].clone();
                scope["tools"] = line["tools"].clone();
                scope
            })
            .collect();
        let webview: Vec<Value> = recorded
            .sends()
            .into_iter()
            .map(|(_, scope)| scope)
            .collect();
        assert_eq!(declared, webview, "{provider_name}: the scopes differ");
        assert_eq!(lines.len(), if local { 4 } else { 2 });
        let after: Vec<Value> = lines
            .iter()
            .map(|line| comparable(line, &provider))
            .collect();
        cases.push(json!({"provider": provider_name, "lines": after}));
    }

    let written = serde_json::to_string_pretty(&json!({
        "about": AUDIT_LINES_ABOUT,
        "cases": cases,
    }))
    .unwrap()
        + "\n";
    let path = super::golden_tests::goldens_dir().join(AUDIT_LINES);
    if std::env::var_os(super::golden_tests::WRITE_ENV).is_some() {
        std::fs::write(&path, &written).unwrap();
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed == written,
        "{AUDIT_LINES} differs from the lines written; rerun with {}=1",
        super::golden_tests::WRITE_ENV
    );
}

#[test]
fn a_reload_ends_a_turn_waiting_for_its_stopped_predecessor() {
    let window = "reload-waiting";
    let folder = vault(window);
    script_server(
        &folder,
        &json!([{"text": "{\"concepts\":[]}", "holdMs": 3000}]),
    );
    let provider = FakeProvider::start(vec![
        Reply::ok(&anthropic_tool_use(&[(
            "toolu_read",
            "get_concepts",
            json!({"slugs": ["elements/a"]}),
        )])),
        Reply::ok(&anthropic_text("The turn after the reload.")),
    ]);
    let mut first = start(
        window,
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        ask_before_every_write(),
    );
    wait_until("the slow tool runs", || server_calls(&folder).len() == 1);
    first.stop();
    let mut waiting = start(
        window,
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    wait_until("the second turn holds its ticket", || {
        crate::llm::requests::registry().is_claimed(window, &waiting.request_id)
    });

    super::command::end_requests_of(Some(window));

    let (result, last) = waiting.finish();
    assert_eq!(result, Err("cancelled".to_string()));
    assert!(
        last.is_none(),
        "a turn ended before it started sent an event"
    );
    assert_eq!(first.ends_with()["kind"], "cancelled");
    assert_eq!(
        provider.chats().len(),
        1,
        "the waiting turn reached the provider"
    );
    wait_until("no turn of the window is left", || {
        super::command::live_turns(window) == 0
    });
}

#[test]
fn stop_and_a_reload_reach_a_turn_that_has_not_started() {
    use super::command::{Starting, TurnControl, end_requests_of, stop_turn};
    let window = "not-started";
    let stopped = std::sync::Arc::new(TurnControl::new(window, "t1", "c1"));
    let reloaded = std::sync::Arc::new(TurnControl::new(window, "t2", "c2"));
    let elsewhere = std::sync::Arc::new(TurnControl::new("not-started-other", "t3", "c1"));
    let _tracked = [&stopped, &reloaded, &elsewhere].map(Starting::track);
    assert_eq!(super::command::live_turns(window), 2);

    assert!(stop_turn(window, "t1"));
    assert!(stopped.is_halted() && !reloaded.is_halted());
    end_requests_of(Some(window));
    assert!(reloaded.is_halted());
    assert!(
        !elsewhere.is_halted(),
        "a reload reached another window's turn"
    );
}

/// A transport that counts what it was asked to post and never reaches a network.
struct CountingTransport(std::sync::atomic::AtomicUsize);

impl crate::llm::logged::Transport for CountingTransport {
    fn post(
        &self,
        _line: &model_calls::llm_audit::AuditReservation,
        _call: &crate::llm::http::Call<'_>,
        _stop: crate::llm::http::Stop<'_>,
    ) -> Result<crate::llm::http::Answer, crate::llm::http::Failure> {
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Err(crate::llm::http::Failure::ConnectionRefused)
    }
}

#[test]
fn a_body_that_differs_from_its_line_is_not_sent() {
    let folder = vault("line-bytes");
    let url = "http://127.0.0.1:9/api/chat";
    let logged = r#"{"model":"qwen3:8b","messages":[]}"#;
    let rewritten = r#"{"model":"qwen3:8b","messages":[{"role":"user","content":"more"}]}"#;
    let transport = CountingTransport(std::sync::atomic::AtomicUsize::default());
    for (body, posts) in [(rewritten, 0), (logged, 1)] {
        let line = model_calls::llm_audit::reserve(
            &folder,
            crate::llm::chat::verify_draft(url, logged),
            model_calls::llm_audit::START_WAIT,
        )
        .unwrap();
        let post = crate::llm::logged::LoggedPost {
            url,
            headers: &[],
            body,
            total: std::time::Duration::from_secs(1),
        };
        let sent = crate::llm::logged::send_logged(
            line,
            &post,
            &transport,
            crate::llm::http::Stop::Never,
            super::outbound::counted(crate::llm::chat::verify_outcome),
        );
        assert!(
            matches!(
                sent,
                crate::llm::logged::Sent {
                    answer: Err(_),
                    closed: Ok(())
                }
            ),
            "{body}"
        );
        assert_eq!(
            transport.0.load(std::sync::atomic::Ordering::SeqCst),
            posts,
            "{body}"
        );
    }
    let lines = audit_lines(&folder);
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[0]["outcome"], "not-sent");
    assert_eq!(lines[1]["outcome"], "error");
    assert!(last_line_is_an_end(&folder));
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn a_key_the_vendor_repeats_in_any_spelling_drops_its_sentence() {
    let escaped: String = KEY_MARKER
        .chars()
        .map(|character| format!("\\u{:04x}", character as u32))
        .collect();
    let echoed_escaped = format!(
        r#"{{"type":"error","error":{{"type":"authentication_error","message":"bad key {escaped}"}}}}"#
    );
    // Each beside the escaped key: what one JSON reader takes and another refuses.
    let huge_number = format!(
        r#"{{"type":"error","error":{{"type":"authentication_error","message":"bad key {escaped}","pad":1e400}}}}"#
    );
    let lone_surrogate = format!(
        r#"{{"type":"error","error":{{"type":"authentication_error","message":"bad key {escaped} \ud800"}}}}"#
    );
    let deep = format!("{}1{}", "[".repeat(200), "]".repeat(200));
    let deeply_nested = format!(
        r#"{{"type":"error","error":{{"type":"authentication_error","message":"bad key {escaped}"}},"pad":{deep}}}"#
    );
    // No reader takes this one, so nothing was checked: it counts as repeating the key.
    let unreadable = format!("{echoed_escaped} and more");
    let marker_only = r#"{"type":"error","error":{"type":"invalid_request_error","message":"field [key removed] is not allowed"}}"#;
    // A tool call's `arguments` is JSON inside a JSON string, read a second time by the adapter.
    let tool_call = |arguments: &str| {
        json!({"choices": [{
            "message": {"role": "assistant", "content": null, "tool_calls": [{
                "id": "call_1",
                "type": "function",
                "function": {"name": "get_concepts", "arguments": arguments}
            }]},
            "finish_reason": "tool_calls"
        }]})
        .to_string()
    };
    let twice = tool_call(&format!(r#"{{"slugs":["{escaped}"]}}"#));
    let inner = serde_json::to_string(&format!(r#"{{"k":"{escaped}"}}"#)).unwrap();
    let three_times = tool_call(&format!(r#"{{"slugs":["elements/a"],"note":{inner}}}"#));
    // Deeper than the reader looks: still JSON at its last level, so taken as repeating the key.
    let mut nested = format!(r#"{{"k":"{escaped}"}}"#);
    for _ in 0..6 {
        nested = format!(r#"{{"n":{}}}"#, serde_json::to_string(&nested).unwrap());
    }
    let seven_times = tool_call(&nested);
    let openai_text = json!({"choices": [{
        "message": {"role": "assistant", "content": "Read."},
        "finish_reason": "stop"
    }]})
    .to_string();
    for (window, provider_name, body, detail) in [
        (
            "key-twice-escaped",
            ProviderName::Openai,
            twice.as_str(),
            Value::Null,
        ),
        (
            "key-three-times",
            ProviderName::Openai,
            three_times.as_str(),
            Value::Null,
        ),
        (
            "key-seven-times",
            ProviderName::Openai,
            seven_times.as_str(),
            Value::Null,
        ),
        (
            "key-escaped",
            ProviderName::Anthropic,
            echoed_escaped.as_str(),
            Value::Null,
        ),
        (
            "key-huge-number",
            ProviderName::Anthropic,
            huge_number.as_str(),
            Value::Null,
        ),
        (
            "key-lone-surrogate",
            ProviderName::Anthropic,
            lone_surrogate.as_str(),
            Value::Null,
        ),
        (
            "key-deeply-nested",
            ProviderName::Anthropic,
            deeply_nested.as_str(),
            Value::Null,
        ),
        (
            "key-unreadable",
            ProviderName::Anthropic,
            unreadable.as_str(),
            Value::Null,
        ),
        (
            "key-marker",
            ProviderName::Anthropic,
            marker_only,
            json!("field [key removed] is not allowed"),
        ),
    ] {
        let folder = vault(window);
        let provider = FakeProvider::start(vec![Reply::ok(body), Reply::ok(&openai_text)]);
        let mut run = start(
            window,
            turn(provider_name, &folder, "c1", None),
            vendor_deps(provider.address),
            ask_before_every_write(),
        );
        let last = run.ends_with();
        assert_eq!(last["kind"], "error", "{window}");
        assert_eq!(last["detail"], detail, "{window}");
        run.assert_kept_private(&[]);
    }
}

struct PanickingKeys;

impl super::outbound::Keys for PanickingKeys {
    fn key(&self, _provider: ProviderName) -> Result<String, String> {
        panic!("panic-marker-41c7 {KEY_MARKER}")
    }
}

#[test]
fn a_runner_fault_before_the_first_send_names_no_panic_text() {
    let folder = vault("runner-fault");
    let provider = FakeProvider::start(Vec::new());
    let deps = super::command::Deps {
        keys: std::sync::Arc::new(PanickingKeys),
        ..vendor_deps(provider.address)
    };
    let mut run = start(
        "runner-fault",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        deps,
        never_answer(),
    );
    let last = run.ends_with();
    assert_eq!(
        (&last["kind"], &last["code"]),
        (&json!("error"), &json!("failed"))
    );
    assert_eq!(last["detail"], Value::Null);
    run.assert_kept_private(&["panic-marker-41c7"]);
    assert_eq!(provider.connections(), 0);
}

#[test]
fn a_request_out_of_bounds_is_refused_before_anything_is_read() {
    let folder = vault("bounds");
    let provider = FakeProvider::start(Vec::new());
    let base = || turn(ProviderName::Anthropic, &folder, "c1", None);
    let too_long = "x".repeat(256 * 1024);
    let cases: Vec<(&str, AgentTurnRequest, &str)> = vec![
        (
            "a long system prompt",
            AgentTurnRequest {
                system: too_long.clone(),
                ..base()
            },
            "request-too-large: 262144",
        ),
        (
            "a long question with the rest",
            AgentTurnRequest {
                question: too_long[..200 * 1024].to_string(),
                screen_context_block: too_long[..60 * 1024].to_string(),
                ..base()
            },
            "request-too-large: 262144",
        ),
        (
            "an empty conversation",
            AgentTurnRequest {
                conversation_id: " ".into(),
                ..base()
            },
            "request-invalid",
        ),
        (
            "an oversized model name",
            AgentTurnRequest {
                model: Some("m".repeat(4 * 1024 + 1)),
                ..base()
            },
            "request-invalid",
        ),
        (
            "an oversized conversation id",
            AgentTurnRequest {
                conversation_id: "c".repeat(4 * 1024 + 1),
                ..base()
            },
            "request-invalid",
        ),
        (
            "a vendor named with an address",
            AgentTurnRequest {
                base_url: Some(format!("http://{}", provider.address)),
                ..base()
            },
            "endpoint-fixed-for-provider",
        ),
    ];
    for (what, request, refusal) in cases {
        let mut run = start(
            "bounds",
            request,
            vendor_deps(provider.address),
            never_answer(),
        );
        let (result, last) = run.finish();
        let error = result.expect_err(what);
        assert!(error.starts_with(refusal), "{what}: {error}");
        assert!(last.is_none(), "{what}: an event was sent");
    }
    assert_eq!(provider.connections(), 0);
    assert!(audit_lines(&folder).is_empty());
}

#[test]
fn apply_refuses_a_held_write_named_from_another_conversation_or_vault() {
    let folder = vault("apply-elsewhere");
    let other_vault = vault("apply-elsewhere-other");
    let input =
        json!({"concepts": [{"slug": "elements/held", "kind": "element", "title": "Held"}]});
    let run = held_write_turn("apply-elsewhere", &folder, &input);
    let held = run.held_ids();
    assert_eq!(held.len(), 1);
    let conversations = crate::vault_agent_tools::conversations();
    let apply = |conversation: &str, vault: &std::path::Path| {
        conversations.apply_held(
            crate::vault_agent_tools::tests::fake_program,
            "apply-elsewhere",
            conversation,
            &vault.to_string_lossy(),
            &held[0],
        )
    };
    assert_eq!(apply("c2", &folder).unwrap_err(), "held-write-unknown");
    assert_eq!(apply("c1", &other_vault).unwrap_err(), "held-write-unknown");
    assert!(server_calls(&folder).is_empty());
    assert!(server_calls(&other_vault).is_empty());
    // Still held for its own conversation and vault.
    assert!(apply("c1", &folder).is_ok());
    assert_eq!(server_calls(&folder).len(), 1);
    close("apply-elsewhere", "c1");
}

#[test]
fn a_call_to_another_host_than_its_line_is_not_sent() {
    let folder = vault("line-host");
    let logged = "http://127.0.0.1:11434/api/chat";
    let body = r#"{"model":"qwen3:8b","messages":[]}"#;
    let transport = CountingTransport(std::sync::atomic::AtomicUsize::default());
    for (url, posts) in [
        ("https://elsewhere.example/api/chat", 0),
        ("http://127.0.0.1:11435/api/chat", 0),
        ("http://127.0.0.1:11434/v1/other", 1),
    ] {
        let line = model_calls::llm_audit::reserve(
            &folder,
            crate::llm::chat::verify_draft(logged, body),
            model_calls::llm_audit::START_WAIT,
        )
        .unwrap();
        let post = crate::llm::logged::LoggedPost {
            url,
            headers: &[],
            body,
            total: std::time::Duration::from_secs(1),
        };
        let sent = crate::llm::logged::send_logged(
            line,
            &post,
            &transport,
            crate::llm::http::Stop::Never,
            super::outbound::counted(crate::llm::chat::verify_outcome),
        );
        assert!(
            matches!(
                sent,
                crate::llm::logged::Sent {
                    answer: Err(_),
                    closed: Ok(())
                }
            ),
            "{url}"
        );
        assert_eq!(
            transport.0.load(std::sync::atomic::Ordering::SeqCst),
            posts,
            "{url}"
        );
    }
    let lines = audit_lines(&folder);
    let ends: Vec<&Value> = lines.iter().map(|line| &line["outcome"]).collect();
    assert_eq!(ends, ["not-sent", "not-sent", "error"]);
    assert!(lines.iter().all(|line| line["host"] == "127.0.0.1:11434"));
}
