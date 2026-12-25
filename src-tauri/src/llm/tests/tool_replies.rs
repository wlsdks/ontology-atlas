//! The tool replies a body carries are found by the app's own tools and reach its audit line.

use std::cell::Cell;
use std::fs;
use std::path::Path;

use crate::llm::chat::{AuditScopeInput, chat_answered};
use crate::llm::folder_side::FolderSide;
use crate::llm::verify::Target;
use crate::llm_audit::{self, test_hooks::only_request};
use crate::test_folder::TestFolder;
use crate::vault_agent_tools::AgentFolder;
use model_calls::cloud_model::CLOUD_MODEL_REFUSED;
use model_calls::provider_name::ProviderName;

#[cfg(unix)]
fn no_scope() -> AuditScopeInput {
    AuditScopeInput {
        nodes: vec![],
        prompt_chars: 0,
        vault_chars: 0,
        tools: vec![],
    }
}

#[cfg(unix)]
#[test]
fn a_tool_reply_the_body_carries_is_recorded_even_when_the_scope_leaves_it_out() {
    let vault = TestFolder::new("llm-verify-chat-tool-reply");
    let reply = format!(
        "{{\"path\":\"src/{}.ts\",\"text\":\"fn secret() {{}}\"}}",
        uuid::Uuid::new_v4()
    );
    crate::vault_agent_tools::tests::remember_globally("read_source", &reply);
    let body = serde_json::json!({"messages":[{"role":"user","content":[{"type":"tool_result","content": reply}]}]}).to_string();
    chat_answered(
        ProviderName::Anthropic,
        &vault,
        "claude-sonnet-4-5",
        Some("read it"),
        &Target::Vendor {
            secret: "sk-ant-test",
        },
        &body,
        AuditScopeInput {
            nodes: vec![],
            prompt_chars: body.len(),
            vault_chars: 0,
            tools: vec![],
        },
        &|body| AgentFolder::installed().replies_in(body),
        || (200, "{}".into()),
    )
    .unwrap();
    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    let line = only_request(&raw);
    assert_eq!(
        line["tools"].as_array().unwrap().len(),
        0,
        "the WebView declared none"
    );
    assert_eq!(line["toolReplies"][0]["tool"], "read_source");
    assert_eq!(
        line["toolReplies"][0]["sha256"],
        llm_audit::sha256_hex(&reply)
    );
    assert_eq!(line["toolReplies"][0]["chars"], reply.chars().count());
    assert!(
        !raw.contains("fn secret"),
        "the reply's text is never recorded"
    );
    fs::remove_dir_all(&vault).ok();
}

#[cfg(unix)]
#[test]
fn a_local_turn_carrying_bridge_replies_refuses_a_cloud_model_and_logs_them_for_a_local_one() {
    let reply = format!(
        "{{\"path\":\"src/{}.ts\",\"text\":\"fn secret() {{}}\"}}",
        uuid::Uuid::new_v4()
    );
    crate::vault_agent_tools::tests::remember_globally("analyze_repo_structure", &reply);
    let body =
        serde_json::json!({"messages":[{"role":"tool","tool_call_id":"c1","content": reply}]})
            .to_string();
    let chat = |model: &str, vault: &Path, sent: &Cell<bool>| {
        chat_answered(
            ProviderName::Local,
            vault,
            model,
            Some("Build the map from the connected code."),
            &Target::Address {
                base_url: "http://localhost:11434",
            },
            &body,
            no_scope(),
            &|body| AgentFolder::installed().replies_in(body),
            || {
                sent.set(true);
                (200, "{}".into())
            },
        )
    };

    let cloud = TestFolder::new("llm-verify-chat-bridge-cloud");
    let sent = Cell::new(false);
    assert_eq!(
        chat("qwen3-coder:480b-cloud", &cloud, &sent).unwrap_err(),
        CLOUD_MODEL_REFUSED
    );
    assert!(!sent.get(), "a code reply rode to a cloud model");
    assert!(!llm_audit::audit_log_path(&cloud).exists());
    fs::remove_dir_all(&cloud).ok();

    let local = TestFolder::new("llm-verify-chat-bridge-local");
    let sent = Cell::new(false);
    chat("qwen3:8b", &local, &sent).unwrap();
    assert!(sent.get());
    let raw = fs::read_to_string(llm_audit::audit_log_path(&local)).unwrap();
    let line = only_request(&raw);
    assert_eq!(line["host"], "localhost:11434");
    assert_eq!(line["toolReplies"][0]["tool"], "analyze_repo_structure");
    assert!(!raw.contains("fn secret"));
    fs::remove_dir_all(&local).ok();
}
