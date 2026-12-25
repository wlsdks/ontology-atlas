//! The commands that ask a model stand in several crates; what holds of all of them is held here.

use std::fs;
use std::path::Path;

#[test]
fn no_command_here_hands_the_key_back_to_the_webview() {
    // Each command is bound to its return type; the bare String is the request id, never a key.
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    let of_the_turn = root.join("../crates/vault-agent/src");
    files.push(fs::read_to_string(of_the_turn.join("llm.rs")).unwrap());
    production_sources(&of_the_turn.join("llm"), &mut files);
    for of_a_question in ["source_chat.rs", "source_model.rs"] {
        let file = root
            .join("../crates/git-history/src/briefing")
            .join(of_a_question);
        files.push(fs::read_to_string(file).unwrap());
    }
    production_sources(&root.join("../crates/model-calls/src"), &mut files);
    let mut signatures = Vec::new();
    for file in files {
        let source = format!("\n{}", file.replace("\r\n", "\n"));
        for (idx, _) in source.match_indices("\n#[tauri::command") {
            let rest = &source[idx..];
            let signature = &rest[..rest.find('{').unwrap_or(rest.len())];
            if signature.contains("]\npub fn ") || signature.contains("]\npub async fn ") {
                signatures.push(signature.to_string());
            }
        }
    }
    assert_eq!(
        signatures.len(),
        12,
        "only the saving, telling and erasing of a key, the vault/source connection probes, the source briefing, the agent turn and its \
         gate, the Compile turn, and request prepare/cancel"
    );
    let allowed = [
        ("fn secret_set(", "Result<SecretStatus, String>"),
        ("fn secret_status(", "Result<SecretStatus, String>"),
        ("fn secret_clear(", "Result<SecretStatus, String>"),
        ("fn secret_verify(", "Result<LlmVerifyResult, String>"),
        ("fn source_model_verify(", "Result<LlmVerifyResult, String>"),
        (
            "fn source_model_capacity(",
            "Result<SourceModelCapacity, String>",
        ),
        ("fn source_briefing_chat(", "Result<LlmChatEcho, String>"),
        ("fn compile_turn(", "Result<CompileTurnEnd, String>"),
        ("fn agent_turn(", "Result<(), String>"),
        ("fn agent_turn_gate(", ") -> bool"),
        ("fn llm_chat_prepare(", "Result<String, String>"),
        ("fn llm_chat_cancel(", ") -> bool"),
    ];
    for signature in signatures {
        assert!(
            allowed
                .iter()
                .any(|(name, ret)| signature.contains(name) && signature.contains(ret)),
            "command return type is outside the allowlist: {signature}"
        );
    }
}

/// Every production file under `dir`; tests are skipped so test text cannot satisfy the check.
fn production_sources(dir: &Path, out: &mut Vec<String>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        if path.is_dir() {
            if name != "tests" {
                production_sources(&path, out);
            }
        } else if name.ends_with(".rs") && name != "tests.rs" && !name.ends_with("_tests.rs") {
            out.push(fs::read_to_string(&path).unwrap());
        }
    }
}

#[test]
fn a_request_names_the_app_s_own_version() {
    assert_eq!(
        model_calls::http::USER_AGENT,
        concat!("ontology-atlas/", env!("CARGO_PKG_VERSION"))
    );
}
