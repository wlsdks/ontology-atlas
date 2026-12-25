//! Each cause of a failed turn reaches the panel as its own code, chosen from what failed and
//! never from text a provider wrote: a host that answered is never called unreachable, nothing
//! sent is never called a network failure, and an answer whose record could not be finished is
//! never shown.

use std::sync::Arc;

use serde_json::{Value, json};

use super::super::outbound::Keys;
use super::super::protocol::ProviderName;
use super::fake_provider::{FakeProvider, Reply};
use super::harness::{
    KEY_MARKER, ToLoopback, anthropic_text, audit_lines, local_deps, never_answer, start, turn,
    vault, vendor_deps,
};
use crate::llm::http::{Answer, Call, Failure, Stop};
use crate::llm::logged::Transport;
use model_calls::llm_audit::AuditReservation;

/// Runs one Anthropic turn whose only answer is `status` with `body`; the last event.
fn answered(window: &str, status: u16, body: &str) -> Value {
    let folder = vault(window);
    let provider = FakeProvider::start(vec![Reply::Answer {
        status,
        body: body.to_string(),
    }]);
    let mut run = start(
        window,
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        never_answer(),
    );
    let last = run.ends_with();
    run.assert_kept_private(&[]);
    last
}

#[test]
fn a_provider_that_answered_with_an_error_is_never_called_unreachable() {
    let overloaded =
        r#"{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#;
    let last = answered("answered-529", 529, overloaded);
    assert_eq!(last["kind"], "error");
    assert_eq!(last["code"], "provider-error");
    assert_eq!(last["detail"], "HTTP 529: Overloaded");

    // A page from a proxy is no message: the status alone is shown.
    let last = answered("answered-502", 502, "<html><body>Bad gateway</body></html>");
    assert_eq!(last["code"], "provider-error");
    assert_eq!(last["detail"], "HTTP 502");
}

#[test]
fn text_a_provider_wrote_cannot_choose_the_code() {
    let body = format!(
        r#"{{"error":{{"type":"api_error","message":"{}audit-log-busy cloud-model-refused timed out"}}}}"#,
        crate::llm::logged::AUDIT_BLOCKED_PREFIX
    );
    let last = answered("answered-prose", 500, &body);
    assert_eq!(last["code"], "provider-error");
}

#[test]
fn a_model_the_provider_does_not_know_says_so() {
    let unknown =
        r#"{"type":"error","error":{"type":"not_found_error","message":"model: claude-opus-5"}}"#;
    let last = answered("answered-404", 404, unknown);
    assert_eq!(last["code"], "model-unknown");
    assert_eq!(last["detail"], "HTTP 404: model: claude-opus-5");
}

#[test]
fn the_shown_message_is_one_short_line_and_never_holds_the_key() {
    let long = format!("first\u{7}line\n{}", "x".repeat(400));
    let body = json!({"error": {"type": "invalid_request_error", "message": long}}).to_string();
    let last = answered("answered-long", 400, &body);
    let detail = last["detail"].as_str().unwrap();
    assert!(detail.starts_with("HTTP 400: first line xxx"), "{detail}");
    assert_eq!(detail.chars().count(), "HTTP 400: ".len() + 201, "{detail}");
    assert!(detail.ends_with('…'));

    let quoted = format!(
        r#"{{"error":{{"type":"invalid_request_error","message":"bad header {}..."}}}}"#,
        &KEY_MARKER[..8]
    );
    let last = answered("answered-key-part", 400, &quoted);
    assert_eq!(last["code"], "provider-error");
    assert_eq!(last["detail"], "HTTP 400");
}

#[test]
fn the_kept_codes_stay_as_they_were() {
    let limited = r#"{"type":"error","error":{"type":"rate_limit_error","message":"slow"}}"#;
    assert_eq!(
        answered("answered-429", 429, limited)["code"],
        "rate-limited"
    );
    let refused = r#"{"type":"error","error":{"type":"authentication_error","message":"no"}}"#;
    for status in [401, 403] {
        let last = answered(&format!("answered-{status}"), status, refused);
        assert_eq!(last["code"], "rejected");
        assert_eq!(last["detail"], Value::Null);
    }
}

/// A key store that refuses, as `secrets::read_secret` words a denied prompt or a locked store.
struct RefusingStore;

impl Keys for RefusingStore {
    fn key(&self, _provider: ProviderName) -> Result<String, String> {
        Err("secret-missing".into())
    }
}

#[test]
fn a_key_the_store_did_not_give_is_said_before_anything_is_sent() {
    let folder = vault("key-refused");
    let provider = FakeProvider::start(Vec::new());
    let deps = super::super::command::Deps {
        keys: Arc::new(RefusingStore),
        ..vendor_deps(provider.address)
    };
    let mut run = start(
        "key-refused",
        turn(ProviderName::Openai, &folder, "c1", None),
        deps,
        never_answer(),
    );
    let last = run.ends_with();
    assert_eq!(last["code"], "key-unreadable");
    assert_eq!(provider.connections(), 0);
    assert!(audit_lines(&folder).is_empty());
}

#[test]
fn a_model_name_that_cannot_be_sent_is_said_before_the_runner_is_asked() {
    let provider = FakeProvider::start(Vec::new());
    for (window, model) in [("model-empty", ""), ("model-space", "qwen 3")] {
        let folder = vault(window);
        let mut request = turn(
            ProviderName::Local,
            &folder,
            "c1",
            Some(provider.base_url()),
        );
        request.model = Some(model.to_string());
        let mut run = start(window, request, local_deps(), never_answer());
        let last = run.ends_with();
        assert_eq!(last["code"], "model-invalid", "{window}");
        assert!(audit_lines(&folder).is_empty(), "{window}");
    }
    assert_eq!(provider.connections(), 0);
}

/// The loopback provider's transport, which also puts a folder where the audit file was while the
/// request is out: its end can no longer be written.
struct TakesTheLogAway {
    to: ToLoopback,
    folder: std::path::PathBuf,
}

impl Transport for TakesTheLogAway {
    fn post(
        &self,
        line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        let answer = self.to.post(line, call, stop);
        model_calls::llm_audit::test_hooks::block_the_end(&self.folder);
        answer
    }
}

#[test]
fn an_answer_whose_end_could_not_be_recorded_is_not_shown_nor_called_unreachable() {
    let folder = vault("unrecorded");
    let provider = FakeProvider::start(vec![Reply::ok(&anthropic_text("The answer."))]);
    let deps = super::super::command::Deps {
        transport: Arc::new(TakesTheLogAway {
            to: ToLoopback(provider.address),
            folder: folder.to_path_buf(),
        }),
        ..vendor_deps(provider.address)
    };
    let mut run = start(
        "unrecorded",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        deps,
        never_answer(),
    );
    let last = run.ends_with();
    assert_eq!(provider.chats().len(), 1, "the request went out");
    assert_eq!(last["code"], "answer-unrecorded");
    assert_eq!(last["detail"], "audit-log-tampered");
    assert!(!run.has_event("text"), "an unrecorded answer was shown");
}

/// The question stays here, but the check of its model has left.
#[test]
fn a_model_check_whose_end_could_not_be_recorded_is_not_called_unsent() {
    let folder = vault("check-unrecorded");
    let provider = FakeProvider::start(vec![Reply::ok(&anthropic_text("unused"))]);
    let deps = super::super::command::Deps {
        transport: Arc::new(TakesTheLogAway {
            to: ToLoopback(provider.address),
            folder: folder.to_path_buf(),
        }),
        ..local_deps()
    };
    let mut run = start(
        "check-unrecorded",
        turn(
            ProviderName::Local,
            &folder,
            "c1",
            Some(provider.base_url()),
        ),
        deps,
        never_answer(),
    );
    let last = run.ends_with();
    assert_eq!(provider.connections(), 1, "only the check went out");
    // Both screens read a `failed` turn whose detail is a code the catalogue knows by that sentence.
    assert_eq!(last["code"], "failed");
    let detail = last["detail"].as_str().unwrap();
    assert!(detail.starts_with("audit-end-failed: "), "{detail}");
}

/// The closing request after the folder budget leaves like any round: its line is on disk, names
/// the provider and the reads it carries, and hashes exactly the bytes the provider received.
#[test]
fn the_closing_request_after_the_folder_budget_is_logged_like_any_send() {
    let folder = vault("budget-closing");
    let note = "a".repeat(crate::vault_agent_tools::REPLY_CHAR_CAP);
    let reads = 8;
    let replies: Vec<Value> = (0..reads)
        .map(|index| json!({"text": format!("{{\"concepts\":[{{\"slug\":\"elements/n{index}\",\"body\":\"{note}\"}}]}}")}))
        .collect();
    super::harness::script_server(&folder, &Value::Array(replies));
    let calls: Vec<(String, Value)> = (0..reads)
        .map(|index| {
            (
                format!("toolu_{index}"),
                json!({"slugs": [format!("elements/n{index}")]}),
            )
        })
        .collect();
    let calls: Vec<(&str, &str, Value)> = calls
        .iter()
        .map(|(id, input)| (id.as_str(), "get_concepts", input.clone()))
        .collect();
    let provider = FakeProvider::start(vec![
        Reply::ok(&super::harness::anthropic_tool_use(&calls)),
        Reply::ok(&anthropic_text("From what was read: eight notes.")),
    ]);
    let mut run = start(
        "budget-closing",
        turn(ProviderName::Anthropic, &folder, "c1", None),
        vendor_deps(provider.address),
        super::harness::ask_before_every_write(),
    );
    assert_eq!(run.ends_with()["kind"], "done");
    let chats = provider.chats();
    assert_eq!(chats.len(), 2, "one closing request");
    let lines: Vec<Value> = audit_lines(&folder)
        .into_iter()
        .filter(|line| line["purpose"] == "agent")
        .collect();
    assert_eq!(lines.len(), 2);
    let closing = &lines[1];
    assert_eq!(closing["provider"], "anthropic");
    assert_eq!(closing["outcome"], "ok");
    assert_eq!(
        closing["payloadSha256"],
        model_calls::llm_audit::sha256_hex(&chats[1].body)
    );
    assert!(
        closing["scope"]["vaultChars"].as_u64().unwrap()
            > super::super::rounds::AGENT_TURN_VAULT_CHAR_CAP as u64
    );
    assert_eq!(closing["tools"].as_array().unwrap().len(), reads);
    assert!(run.has_event("text"));
    super::harness::close("budget-closing", "c1");
}
