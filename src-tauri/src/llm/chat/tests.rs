#[cfg(unix)]
mod cancellation;
#[cfg(unix)]
use super::request::ANTHROPIC_CHAT_URL;
use super::*;
use crate::llm::tests::temp_vault;
use std::cell::Cell;
use std::fs;

#[test]
fn construction_refuses_remote_https_and_large_payloads() {
    let remote = ChatRequest {
        url: "https://example.com/v1/chat/completions".into(),
        headers: vec![],
        body: "marker".into(),
    };
    assert!(construction_request_policy(&remote).is_err());
    let oversized = ChatRequest {
        url: "http://127.0.0.1:11434/v1/chat/completions".into(),
        headers: vec![],
        body: "x".repeat(64 * 1024 + 1),
    };
    assert!(construction_request_policy(&oversized).is_err());
}

fn no_scope() -> AuditScopeInput {
    AuditScopeInput {
        nodes: vec![],
        prompt_chars: 0,
        vault_chars: 0,
        tools: vec![],
    }
}

#[test]
fn a_loopback_chat_refuses_a_cloud_model_name_before_anything_is_recorded_or_sent() {
    for model in [
        "gpt-oss:120b-cloud",
        "deepseek-v3.1:671b-cloud",
        "qwen3-coder:cloud",
    ] {
        let vault = temp_vault("chat-cloud-name");
        let sent = Cell::new(false);
        let result = chat_with(
            LOCAL_PROVIDER,
            &vault,
            model,
            Some("question"),
            &Target::Address {
                base_url: "http://localhost:11434",
            },
            "{}",
            no_scope(),
            |_| {
                sent.set(true);
                Ok(ChatEcho {
                    status: 200,
                    body: "{}".into(),
                })
            },
        );
        assert_eq!(result.unwrap_err(), CLOUD_MODEL_REFUSED, "{model}");
        assert!(!sent.get(), "{model} was sent");
        assert!(!llm_audit::audit_log_path(&vault).exists());
        fs::remove_dir_all(&vault).ok();
    }
}

#[test]
fn a_loopback_chat_refuses_a_model_ollama_marks_as_remote() {
    let asked = Cell::new(None::<(String, String)>);
    let result = refuse_remote_local_model(
        "http://127.0.0.1:11434/v1",
        "team-model",
        |url, body| {
            asked.set(Some((url.to_string(), body.to_string())));
            Ok((
            200,
            r#"{"details":{"family":"gptoss"},"remote_host":"https://ollama.com:443","remote_model":"gpt-oss:120b"}"#
                .into(),
        ))
        },
    );
    assert_eq!(result.unwrap_err(), CLOUD_MODEL_REFUSED);
    let (url, body) = asked.take().expect("Ollama was asked about the model");
    assert_eq!(url, "http://127.0.0.1:11434/api/show");
    assert_eq!(body, r#"{"model":"team-model"}"#);
}

#[test]
fn a_loopback_chat_goes_ahead_for_a_model_on_this_computer_or_a_runner_that_is_not_ollama() {
    let local = r#"{"details":{"family":"qwen3"},"model_info":{"general.architecture":"qwen3"}}"#;
    assert!(
        refuse_remote_local_model("http://localhost:11434", "qwen3:8b", |_, _| {
            Ok((200, local.into()))
        })
        .is_ok()
    );
    for status in [404, 405] {
        assert!(
            refuse_remote_local_model("http://localhost:1234/v1", "qwen3-8b", |_, _| {
                Ok((status, String::new()))
            })
            .is_ok()
        );
    }
    let unanswered = refuse_remote_local_model("http://localhost:11434", "qwen3:8b", |_, _| {
        Ok((500, "".into()))
    });
    assert_eq!(unanswered.unwrap_err(), "cloud-model-unconfirmed: 500");
}

#[cfg(unix)]
#[test]
fn a_remote_address_keeps_every_model_and_is_not_asked() {
    let asked = Cell::new(false);
    assert!(
        refuse_remote_local_model(
            "https://box.example.com:8080",
            "gpt-oss:120b-cloud",
            |_, _| {
                asked.set(true);
                Ok((200, r#"{"remote_host":"https://ollama.com:443"}"#.into()))
            }
        )
        .is_ok()
    );
    assert!(!asked.get());

    let vault = temp_vault("chat-remote-cloud");
    let sent = Cell::new(false);
    chat_with(
        LOCAL_PROVIDER,
        &vault,
        "gpt-oss:120b-cloud",
        Some("question"),
        &Target::Address {
            base_url: "https://box.example.com:8080",
        },
        "{}",
        no_scope(),
        |_| {
            sent.set(true);
            Ok(ChatEcho {
                status: 200,
                body: "{}".into(),
            })
        },
    )
    .unwrap();
    assert!(sent.get());
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_chat_round_trip_refuses_to_send_when_the_audit_line_cannot_be_written() {
    let vault = temp_vault("chat-blocked");
    fs::write(vault.join(".ontology-atlas"), b"not a directory").unwrap();
    let sent = Cell::new(false);
    let result = chat_with(
        "anthropic",
        &vault,
        "claude-sonnet-4-5",
        Some("빠진 관계 이어줘"),
        &Target::Vendor {
            secret: "sk-ant-test",
        },
        "{}",
        AuditScopeInput {
            nodes: vec![],
            prompt_chars: 0,
            vault_chars: 0,
            tools: vec![],
        },
        |_| {
            sent.set(true);
            Ok(ChatEcho {
                status: 200,
                body: "{}".into(),
            })
        },
    );
    assert!(result.is_err());
    assert!(!sent.get(), "sent although the audit write failed");
    assert!(!llm_audit::audit_log_path(&vault).exists());
    fs::remove_dir_all(&vault).ok();
}

#[cfg(unix)]
#[test]
fn a_chat_round_trip_records_purpose_scope_and_the_tools_that_rode_along() {
    let vault = temp_vault("chat-ok");
    let body = r#"{"model":"claude-sonnet-4-5","messages":[]}"#;
    let result = chat_with(
        "anthropic",
        &vault,
        "claude-sonnet-4-5",
        Some("이 노드에 빠진 관계 이어줘"),
        &Target::Vendor {
            secret: "sk-ant-test",
        },
        body,
        AuditScopeInput {
            nodes: vec!["capabilities/payment".into()],
            prompt_chars: 2_100,
            vault_chars: 1_020,
            tools: vec![AuditToolRef {
                name: "get_concept".into(),
                target: "capabilities/payment".into(),
            }],
        },
        |request| {
            assert_eq!(request.url, ANTHROPIC_CHAT_URL);
            Ok(ChatEcho {
                status: 200,
                body: "{\"content\":[]}".into(),
            })
        },
    )
    .unwrap();
    assert_eq!(result.status, 200);
    assert_eq!(result.host, "api.anthropic.com");

    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    assert_eq!(raw.lines().count(), 1, "one round trip, one line");
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(line["purpose"], "agent");
    assert_eq!(line["outcome"], "ok");
    assert_eq!(line["question"], "이 노드에 빠진 관계 이어줘");
    assert_eq!(line["scope"]["vaultChars"], 1_020);
    assert_eq!(line["scope"]["nodes"][0], "capabilities/payment");
    assert_eq!(line["tools"][0]["name"], "get_concept");
    assert_eq!(line["model"], "claude-sonnet-4-5");
    assert_eq!(line["payloadSha256"], llm_audit::sha256_hex(body));
    assert_eq!(line["responseChars"], 14);
    assert!(
        !raw.contains("content\\\":[]"),
        "the response body must not be logged"
    );
    fs::remove_dir_all(&vault).ok();
}

#[cfg(unix)]
#[test]
fn the_agent_line_this_module_writes_matches_the_shared_reader_fixture() {
    // Writer and reader (`llm-audit-log.ts`) share this fixture; only timestamp and
    // duration are excluded.
    let fixture = include_str!("../../../../tests/fixtures/llm-audit-log.sample.jsonl");
    let expected: serde_json::Value = fixture
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap())
        .find(|line| line["purpose"] == "agent")
        .expect("fixture must contain an agent line");

    let vault = temp_vault("chat-fixture");
    chat_with(
        "anthropic",
        &vault,
        "claude-sonnet-4-5",
        Some("이 노드에 빠진 관계 이어줘"),
        &Target::Vendor {
            secret: "sk-ant-test",
        },
        r#"{"model":"claude-sonnet-4-5","messages":[]}"#,
        AuditScopeInput {
            nodes: vec!["capabilities/payment".into()],
            prompt_chars: 2_100,
            vault_chars: 1_020,
            tools: vec![AuditToolRef {
                name: "get_concept".into(),
                target: "capabilities/payment".into(),
            }],
        },
        |_| {
            Ok(ChatEcho {
                status: 200,
                body: "x".repeat(812),
            })
        },
    )
    .unwrap();
    let mut actual: serde_json::Value = serde_json::from_str(
        fs::read_to_string(llm_audit::audit_log_path(&vault))
            .unwrap()
            .trim(),
    )
    .unwrap();
    let mut expected = expected;
    for volatile in ["at", "durationMs"] {
        actual[volatile] = serde_json::Value::Null;
        expected[volatile] = serde_json::Value::Null;
    }
    assert_eq!(actual, expected);
    fs::remove_dir_all(&vault).ok();
}

#[cfg(unix)]
#[test]
fn a_failed_chat_is_still_recorded_before_the_error_surfaces() {
    let vault = temp_vault("chat-neterr");
    let result = chat_with(
        "openai",
        &vault,
        "gpt-4.1",
        None,
        &Target::Vendor { secret: "sk-test" },
        "{}",
        AuditScopeInput {
            nodes: vec![],
            prompt_chars: 10,
            vault_chars: 0,
            tools: vec![],
        },
        |_| Err("응답을 받지 못했어요: offline".into()),
    );
    assert!(result.is_err());
    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(line["outcome"], "error");
    assert_eq!(line["purpose"], "agent");
    assert_eq!(line["httpStatus"], serde_json::Value::Null);
    fs::remove_dir_all(&vault).ok();
}

#[cfg(unix)]
#[test]
fn a_rejected_chat_key_is_recorded_as_denied() {
    let vault = temp_vault("chat-denied");
    let result = chat_with(
        "openai",
        &vault,
        "gpt-4.1",
        None,
        &Target::Vendor { secret: "sk-bad" },
        "{}",
        AuditScopeInput {
            nodes: vec![],
            prompt_chars: 10,
            vault_chars: 0,
            tools: vec![],
        },
        |_| {
            Ok(ChatEcho {
                status: 401,
                body: "{\"error\":\"invalid\"}".into(),
            })
        },
    )
    .unwrap();
    assert_eq!(result.status, 401);
    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(line["outcome"], "denied");
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_local_chat_cannot_hold_the_panel_for_three_minutes() {
    assert_eq!(LOCAL_CHAT_TIMEOUT, Duration::from_secs(60));
    assert_eq!(CHAT_TIMEOUT, Duration::from_secs(180));
    // A model that takes the request and never answers: the call ends at its timeout.
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let held = std::thread::spawn(move || {
        use std::io::Read;
        // Holds the request until the caller hangs up, or five seconds pass.
        if let Ok((mut stream, _)) = listener.accept() {
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            while matches!(stream.read(&mut [0u8; 1024]), Ok(read) if read > 0) {}
        }
    });
    let request = ChatRequest {
        url: format!("http://{address}/v1/chat/completions"),
        headers: vec![],
        body: "{}".into(),
    };
    let (_sender, mut receiver) = tokio::sync::oneshot::channel();
    let started = std::time::Instant::now();
    let result = send_chat_cancellable(&request, Duration::from_millis(300), &mut receiver);
    let waited = started.elapsed();
    let error = result.err().expect("a silent model gave an answer");
    assert!(error.starts_with("timed-out:"), "{error}");
    assert!(waited < Duration::from_secs(5), "{waited:?}");
    held.join().unwrap();
}

#[cfg(unix)]
#[test]
fn a_local_chat_round_trip_goes_to_the_compatible_endpoint_and_logs_localhost() {
    let vault = temp_vault("local-chat");
    let body = r#"{"model":"qwen3:8b","messages":[]}"#;
    let result = chat_with(
        LOCAL_PROVIDER,
        &vault,
        "qwen3:8b",
        Some("빠진 관계 이어줘"),
        &Target::Address {
            base_url: "http://localhost:11434",
        },
        body,
        AuditScopeInput {
            nodes: vec!["capabilities/payment".into()],
            prompt_chars: 2_100,
            vault_chars: 1_020,
            tools: vec![],
        },
        |request| {
            assert_eq!(request.url, "http://localhost:11434/v1/chat/completions");
            assert_eq!(request.headers.len(), 1);
            assert_eq!(request.headers[0].0, "content-type");
            Ok(ChatEcho {
                status: 200,
                body: "{\"choices\":[]}".into(),
            })
        },
    )
    .unwrap();
    assert_eq!(result.host, "localhost:11434");

    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(line["provider"], "local");
    assert_eq!(line["host"], "localhost:11434");
    assert_eq!(line["model"], "qwen3:8b");
    assert_eq!(line["scope"]["vaultChars"], 1_020);
    assert_eq!(line["v"], 1);
    fs::remove_dir_all(&vault).ok();
}

#[cfg(unix)]
#[test]
fn a_tool_reply_the_body_carries_is_recorded_even_when_the_scope_leaves_it_out() {
    let vault = temp_vault("chat-tool-reply");
    let reply = format!(
        "{{\"path\":\"src/{}.ts\",\"text\":\"fn secret() {{}}\"}}",
        uuid::Uuid::new_v4()
    );
    crate::vault_agent_tools::tests::remember_globally("read_source", &reply);
    let body = serde_json::json!({"messages":[{"role":"user","content":[{"type":"tool_result","content": reply}]}]}).to_string();
    chat_with(
        "anthropic",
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
        |_| {
            Ok(ChatEcho {
                status: 200,
                body: "{}".into(),
            })
        },
    )
    .unwrap();
    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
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
    let send = |model: &str, vault: &Path, sent: &Cell<bool>| {
        chat_with(
            LOCAL_PROVIDER,
            vault,
            model,
            Some("Build the map from the connected code."),
            &Target::Address {
                base_url: "http://localhost:11434",
            },
            &body,
            no_scope(),
            |_| {
                sent.set(true);
                Ok(ChatEcho {
                    status: 200,
                    body: "{}".into(),
                })
            },
        )
    };

    let cloud = temp_vault("chat-bridge-cloud");
    let sent = Cell::new(false);
    assert_eq!(
        send("qwen3-coder:480b-cloud", &cloud, &sent).unwrap_err(),
        CLOUD_MODEL_REFUSED
    );
    assert!(!sent.get(), "a code reply rode to a cloud model");
    assert!(!llm_audit::audit_log_path(&cloud).exists());
    fs::remove_dir_all(&cloud).ok();

    let local = temp_vault("chat-bridge-local");
    let sent = Cell::new(false);
    send("qwen3:8b", &local, &sent).unwrap();
    assert!(sent.get());
    let raw = fs::read_to_string(llm_audit::audit_log_path(&local)).unwrap();
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(line["host"], "localhost:11434");
    assert_eq!(line["toolReplies"][0]["tool"], "analyze_repo_structure");
    assert!(!raw.contains("fn secret"));
    fs::remove_dir_all(&local).ok();
}

#[test]
fn the_model_check_before_a_local_chat_is_recorded_as_a_verify_line() {
    let vault = temp_vault("chat-show-audited");
    let answer = show_audited(
        &vault,
        "http://localhost:11434/api/show",
        "{\"model\":\"qwen3:8b\"}",
        |_, _| Ok((200, "{}".into())),
    )
    .unwrap();
    assert_eq!(answer.0, 200);
    let raw = fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    assert_eq!(raw.lines().count(), 1, "one check, one line");
    let line: serde_json::Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(line["purpose"], "verify");
    assert_eq!(line["host"], "localhost:11434");
    assert_eq!(line["outcome"], "ok");
}

#[test]
fn llm_chat_refuses_a_named_vendor() {
    for vendor in ["anthropic", "openai", "gemini", "Anthropic", "unknown"] {
        for base_url in [None, Some("http://localhost:11434".to_string())] {
            let refused = compile_chat_base_url(vendor, base_url).unwrap_err();
            assert!(
                refused.starts_with("endpoint-fixed-for-provider"),
                "{refused}"
            );
        }
    }
    assert_eq!(
        compile_chat_base_url(LOCAL_PROVIDER, None).unwrap(),
        LOCAL_DEFAULT_BASE_URL
    );
    // The refusal comes first, before a ticket, a vault or a key is read, and this module reads
    // no key at all: the agent turn's send is the only chat that does.
    let source = include_str!("../chat.rs");
    let body = source
        .split("pub async fn llm_chat(")
        .nth(1)
        .and_then(|rest| rest.split(") -> Result<LlmChatEcho, String> {").nth(1))
        .unwrap();
    assert!(
        body.trim_start()
            .starts_with("let base_url = compile_chat_base_url(&provider, base_url)?;")
    );
    assert!(!source.contains("read_secret"));
}

/// The functions of `source` (name, signature line, body), by top-level `fn` items.
fn functions(source: &str) -> Vec<(String, String, String)> {
    let mut found = Vec::new();
    for (start, _) in source
        .match_indices("\nfn ")
        .chain(source.match_indices("\npub"))
    {
        let item = &source[start + 1..];
        let signature = item.lines().next().unwrap_or_default();
        let Some(name_at) = signature.find("fn ") else {
            continue;
        };
        let name: String = signature[name_at + 3..]
            .chars()
            .take_while(|character| character.is_alphanumeric() || *character == '_')
            .collect();
        let body = item.split("\n}\n").next().unwrap_or_default();
        found.push((name, signature.to_string(), body.to_string()));
    }
    found
}

#[test]
fn nothing_here_that_sends_is_reachable_from_another_module() {
    let source = include_str!("../chat.rs");
    let functions = functions(source);
    let mut sending: Vec<&str> = Vec::new();
    // A function sends when it calls the client, or a function here that does; a fixed point.
    loop {
        let before = sending.len();
        for (name, _, body) in &functions {
            let calls_out = body.contains("send_text(") || body.contains("http::send(");
            let calls_sender = sending.iter().any(|sender| {
                *sender != name
                    && ["(", ")", ","]
                        .iter()
                        .any(|next| body.contains(&format!("{sender}{next}")))
            });
            if (calls_out || calls_sender) && !sending.contains(&name.as_str()) {
                sending.push(name);
            }
        }
        if sending.len() == before {
            break;
        }
    }
    assert!(
        sending.contains(&"llm_chat"),
        "the scan found no sender: {sending:?}"
    );
    let reachable: Vec<&str> = functions
        .iter()
        .filter(|(name, signature, _)| {
            sending.contains(&name.as_str()) && signature.starts_with("pub") && name != "llm_chat"
        })
        .map(|(name, _, _)| name.as_str())
        .collect();
    // Another module that sends goes through the agent turn's `send_logged`, which takes a line.
    assert_eq!(
        reachable,
        Vec::<&str>::new(),
        "senders other modules can call"
    );
}
