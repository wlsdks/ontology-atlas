//! Optional Jev judgment. The saved key stays in Keychain; only an explicit
//! app action sends the exact previewed JSON to the fixed TypeSafe endpoint.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use atlas_contract::coded_error::coded;
use granted_vault::blocking::run_blocking;
use model_calls::llm_audit::{
    self, AuditDraft, AuditEnd, AuditPurpose, AuditReservation, AuditScope,
};
use model_calls::logged::{EndOfAnswer, LoggedPost, send_with_line};
use model_calls::secrets::{CLEAR_FAILED, Step, StoredKey, is_cleared, keyring_failure};
use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::time::Duration;

const SERVICE: &str = "Ontology Atlas";
const ACCOUNT: &str = "jev-judgment";
const URL: &str = "https://api.typesafe.ai/v1/systemone";
const HOST: &str = "api.typesafe.ai";
const MODEL: &str = "jev-latest";
const JUDGE_TIMEOUT: Duration = Duration::from_secs(30);

fn entry() -> StoredKey<'static> {
    StoredKey::new(SERVICE, ACCOUNT)
}

fn tail4(secret: &str) -> String {
    let skip = secret.chars().count().saturating_sub(4);
    secret.chars().skip(skip).collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JevSecretStatus {
    stored: bool,
    last4: Option<String>,
}

/// Async: a Keychain prompt waits on the person and must not freeze the window.
#[tauri::command]
pub async fn jev_secret_set(secret: String) -> Result<JevSecretStatus, String> {
    run_blocking(move || jev_secret_set_blocking(secret)).await
}

fn jev_secret_set_blocking(secret: String) -> Result<JevSecretStatus, String> {
    let trimmed = secret.trim();
    if trimmed.is_empty() || trimmed.contains(['\r', '\n']) {
        return Err(coded("secret-empty", "enter one key without line breaks"));
    }
    entry()
        .set_password(trimmed)
        .map_err(|err| keyring_failure("keychain-write-failed", &err))?;
    Ok(JevSecretStatus {
        stored: true,
        last4: Some(tail4(trimmed)),
    })
}

#[tauri::command(async)]
pub fn jev_secret_status() -> Result<JevSecretStatus, String> {
    actor_kit::blocking::in_place(|| match entry().get_password() {
        Ok(secret) => Ok(JevSecretStatus {
            stored: true,
            last4: Some(tail4(&secret)),
        }),
        Err(keyring_core::Error::NoEntry) => Ok(JevSecretStatus {
            stored: false,
            last4: None,
        }),
        Err(err) => Err(keyring_failure("keychain-unavailable", &err)),
    })
}

#[tauri::command]
pub async fn jev_secret_clear() -> Result<JevSecretStatus, String> {
    run_blocking(jev_secret_clear_blocking).await
}

fn jev_secret_clear_blocking() -> Result<JevSecretStatus, String> {
    let handle = entry();
    let deleted = match handle.delete_credential() {
        Ok(()) => Step::Done,
        Err(keyring_core::Error::NoEntry) => Step::Missing,
        Err(_) => Step::Failed,
    };
    let readback = if deleted == Step::Done {
        match handle.get_password() {
            Ok(_) => Step::Done,
            Err(keyring_core::Error::NoEntry) => Step::Missing,
            Err(_) => Step::Failed,
        }
    } else {
        Step::Failed
    };
    if !is_cleared(deleted, readback) {
        return Err(coded(CLEAR_FAILED, ""));
    }
    Ok(JevSecretStatus {
        stored: false,
        last4: None,
    })
}

/// `value[key]` without the panicking `Index` form: a missing key reads as `null`.
fn at<'a>(value: &'a Value, key: &str) -> &'a Value {
    value.get(key).unwrap_or(&Value::Null)
}

fn validate_payload(payload: &str) -> Result<(usize, usize), String> {
    if payload.len() > 16_384 {
        return Err(coded("jev-payload-invalid", "request exceeds 16 KiB"));
    }
    let request: Value =
        serde_json::from_str(payload).map_err(|_| coded("jev-payload-invalid", "invalid JSON"))?;
    let obj = request
        .as_object()
        .ok_or_else(|| coded("jev-payload-invalid", "not an object"))?;
    if obj.len() != 3 || at(&request, "model") != MODEL {
        return Err(coded("jev-payload-invalid", "unexpected request fields"));
    }
    let state = at(&request, "state")
        .as_object()
        .ok_or_else(|| coded("jev-payload-invalid", "missing state"))?;
    if state.len() != 2 {
        return Err(coded("jev-payload-invalid", "unexpected state fields"));
    }
    let claim = state
        .get("claim")
        .and_then(Value::as_str)
        .ok_or_else(|| coded("jev-payload-invalid", "missing claim"))?;
    let evidence = state
        .get("evidence")
        .and_then(Value::as_str)
        .ok_or_else(|| coded("jev-payload-invalid", "missing evidence"))?;
    if claim.trim().is_empty()
        || evidence.trim().is_empty()
        || claim.chars().count() > 2_000
        || evidence.chars().count() > 8_000
    {
        return Err(coded("jev-payload-invalid", "claim or evidence length"));
    }
    let questions = at(&request, "questions")
        .as_object()
        .ok_or_else(|| coded("jev-payload-invalid", "missing questions"))?;
    if questions.len() != 1 || !questions.contains_key("claim_judgment") {
        return Err(coded("jev-payload-invalid", "unexpected questions"));
    }
    let q = questions.get("claim_judgment").unwrap_or(&Value::Null);
    if q["type"] != "choice"
        || q["instructions"] != "Given only the evidence, how does it relate to the claim?"
        || at(at(q, "criteria"), "supported") != "The evidence directly supports the claim."
        || at(at(q, "criteria"), "contradicted")
            != "The evidence directly conflicts with the claim."
        || at(at(q, "criteria"), "insufficient") != "The evidence cannot settle the claim."
        || q["criteria"].as_object().is_none_or(|c| c.len() != 3)
        || q.as_object().is_none_or(|q| q.len() != 3)
    {
        return Err(coded("jev-payload-invalid", "unexpected judgment format"));
    }
    Ok((claim.chars().count(), evidence.chars().count()))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JevJudgment {
    choice: String,
    confidence: f64,
    probabilities: Value,
    response_model: String,
    logged_at: String,
}

fn parse_answer(body: &str, logged_at: String) -> Result<JevJudgment, String> {
    let value: Value =
        serde_json::from_str(body).map_err(|_| coded("jev-response-invalid", "invalid JSON"))?;
    let answer = at(at(&value, "answers"), "claim_judgment");
    let choice = answer["choice"]
        .as_str()
        .filter(|v| matches!(*v, "supported" | "contradicted" | "insufficient"))
        .ok_or_else(|| coded("jev-response-invalid", "unknown choice"))?;
    let confidence = answer["confidence"]
        .as_f64()
        .filter(|v| (0.0..=1.0).contains(v))
        .ok_or_else(|| coded("jev-response-invalid", "invalid confidence"))?;
    let probabilities = &answer["probabilities"];
    let vals: Vec<f64> = ["supported", "contradicted", "insufficient"]
        .iter()
        .map(|key| {
            probabilities[*key]
                .as_f64()
                .filter(|v| (0.0..=1.0).contains(v))
        })
        .collect::<Option<Vec<_>>>()
        .ok_or_else(|| coded("jev-response-invalid", "invalid probabilities"))?;
    if answer["type"] != "choice"
        || probabilities.as_object().is_none_or(|p| p.len() != 3)
        || (vals.iter().sum::<f64>() - 1.0).abs() > 0.02
    {
        return Err(coded("jev-response-invalid", "invalid distribution"));
    }
    let response_model = at(&value, "model")
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| coded("jev-response-invalid", "missing model"))?;
    Ok(JevJudgment {
        choice: choice.into(),
        confidence,
        probabilities: probabilities.clone(),
        response_model: response_model.into(),
        logged_at,
    })
}

fn judge_with<F>(
    vault_path: &Path,
    payload: &str,
    secret: &str,
    send: F,
) -> Result<JevJudgment, String>
where
    F: FnOnce(AuditReservation, &LoggedPost<'_>, EndOfAnswer<'_>) -> Result<(u16, String), String>,
{
    let (claim_chars, evidence_chars) = validate_payload(payload)?;
    let logged_at = llm_audit::now_iso();
    // What leaves is the person's own claim and evidence, never vault content, so
    // the audit scope records `vault_chars: 0`.
    let reservation = llm_audit::reserve(
        vault_path,
        AuditDraft {
            v: 1,
            at: logged_at.clone(),
            provider: "jev".into(),
            host: HOST.into(),
            model: Some(MODEL.into()),
            purpose: AuditPurpose::Judgment,
            question: None,
            scope: AuditScope {
                nodes: vec![],
                prompt_chars: claim_chars + evidence_chars,
                vault_chars: 0,
            },
            tools: None,
            tool_replies: Vec::new(),
            payload_sha256: llm_audit::sha256_hex(payload),
            embed: None,
            download: None,
        },
        llm_audit::START_WAIT,
    )
    .map_err(|err| format!("audit-blocked:{err}"))?;
    let headers = [
        ("authorization".to_string(), format!("Bearer {secret}")),
        ("content-type".to_string(), "application/json".to_string()),
    ];
    let post = LoggedPost {
        url: URL,
        headers: &headers,
        body: payload,
        total: JUDGE_TIMEOUT,
    };
    let mut parsed = None;
    let (status, _) = send(reservation, &post, &mut |status, body| match status {
        200..=299 => {
            let judgment = parsed.insert(parse_answer(body, logged_at.clone()));
            if judgment.is_ok() {
                AuditEnd::Ok
            } else {
                AuditEnd::Error
            }
        }
        401 | 403 => AuditEnd::Denied,
        _ => AuditEnd::Error,
    })?;
    if !(200..300).contains(&status) {
        return Err(coded("jev-http-failed", status));
    }
    parsed.ok_or_else(|| coded("jev-response-invalid", "missing parsed answer"))?
}

/// `async` keeps the up-to-30-second network wait off the macOS main thread,
/// as the `secret_verify` command does in `llm/`.
#[tauri::command(async)]
pub fn jev_judge(vault_path: String, payload: String) -> Result<JevJudgment, String> {
    actor_kit::blocking::in_place(|| {
        // The judgment writes an audit line under the vault and sends the payload out, so
        // the vault must be a granted root — checked before the keychain is touched.
        let vault = granted_vault::GrantedVault::named(&vault_path)?;
        validate_payload(&payload)?;
        let secret = entry().get_password().map_err(|err| {
            model_calls::secrets::key_read_error(&err, "Jev", || coded("secret-missing", "Jev"))
        })?;
        if secret.contains(['\r', '\n']) {
            return Err(coded("secret-has-newline", ""));
        }
        judge_with(&vault, &payload, &secret, send_with_line)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use model_calls::logged::answer_with_line;
    use std::cell::Cell;
    use std::fs;

    /// The web side reads the same fixture, so preview and bridge shapes cannot drift.
    const SAMPLE_REQUEST: &str = include_str!("../../../../tests/fixtures/jev-request.sample.json");

    const OK_ANSWER: &str = r#"{"model":"jev-1.13.0","answers":{"claim_judgment":{"type":"choice","choice":"contradicted","confidence":0.91,"probabilities":{"supported":0.04,"contradicted":0.91,"insufficient":0.05}}}}"#;

    #[test]
    fn a_judgement_for_a_folder_nobody_granted_is_refused() {
        let home = tempfile::tempdir().expect("a temporary folder");
        let _scope = granted_vault::EnforcedScope::granting(&[]);
        let root = home.path().to_string_lossy().to_string();
        let judged = jev_judge(root, "{}".into()).unwrap_err();
        assert!(judged.contains("not-granted"), "{judged}");
    }

    /// Tauri runs the status command on a runtime worker; it must answer there, never panic.
    #[test]
    fn the_jev_key_saves_reads_on_a_runtime_worker_and_clears() {
        let status = || {
            let read = tauri::async_runtime::spawn(async { jev_secret_status() });
            tauri::async_runtime::block_on(read).expect("the Jev key read panicked")
        };
        assert!(jev_secret_set_blocking("jev\nkey".into()).is_err());
        assert_eq!(
            jev_secret_set_blocking(" jev-key-9876 ".into())
                .unwrap()
                .last4
                .as_deref(),
            Some("9876")
        );
        let stored = status().unwrap();
        assert!(stored.stored);
        assert_eq!(stored.last4.as_deref(), Some("9876"));
        assert!(!jev_secret_clear_blocking().unwrap().stored);
        assert!(!status().unwrap().stored, "a cleared key reads as absent");
    }

    fn temp_vault(tag: &str) -> crate::test_folder::TestFolder {
        let dir = crate::test_folder::TestFolder::new(&format!("jev-{tag}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_request_the_screen_previews_is_the_request_this_bridge_accepts() {
        let (claim_chars, evidence_chars) = validate_payload(SAMPLE_REQUEST.trim()).unwrap();
        assert_eq!(
            claim_chars,
            "A refund request immediately restores inventory."
                .chars()
                .count()
        );
        assert_eq!(
            evidence_chars,
            "After refund approval, a stock-restoration job is queued."
                .chars()
                .count()
        );
    }

    #[test]
    fn rejects_unexpected_transfer_shapes() {
        assert!(
            validate_payload(
                r#"{"model":"jev-latest","state":{"claim":"a","evidence":"b"},"questions":{}}"#
            )
            .is_err()
        );
        let extra_field = SAMPLE_REQUEST.replacen('{', r#"{"vault":"all of it","#, 1);
        assert_eq!(
            validate_payload(extra_field.trim()),
            Err(coded("jev-payload-invalid", "unexpected request fields"))
        );
        let other_model = SAMPLE_REQUEST.replace("jev-latest", "jev-other");
        assert!(validate_payload(other_model.trim()).is_err());
        let extra_state =
            SAMPLE_REQUEST.replace(r#""state":{"#, r#""state":{"vault":"all of it","#);
        assert!(validate_payload(extra_state.trim()).is_err());
        let empty_claim =
            SAMPLE_REQUEST.replace("A refund request immediately restores inventory.", "  ");
        assert!(validate_payload(empty_claim.trim()).is_err());
        let oversized = format!("{}{}", SAMPLE_REQUEST.trim(), " ".repeat(16_385));
        assert!(validate_payload(&oversized).is_err());
    }

    /// Every command answers with a type that cannot hold the key.
    #[test]
    fn commands_never_hand_the_key_back() {
        let status = "Result<JevSecretStatus,String>";
        assert_eq!(
            model_calls::secrets::command_answers(include_str!("jev.rs")),
            [status, status, status, "Result<JevJudgment,String>"]
        );
        let saved = JevSecretStatus {
            stored: true,
            last4: Some(tail4("sk-the-whole-key")),
        };
        assert_eq!(
            serde_json::to_value(saved).unwrap(),
            serde_json::json!({ "stored": true, "last4": "-key" })
        );
    }

    #[test]
    fn reads_only_a_well_formed_three_way_answer() {
        let judgment = parse_answer(OK_ANSWER, "2026-09-25T00:00:00.000Z".into()).unwrap();
        assert_eq!(judgment.choice, "contradicted");
        assert_eq!(judgment.response_model, "jev-1.13.0");
        assert!(
            parse_answer(
                &OK_ANSWER.replace("\"choice\":\"contradicted\"", "\"choice\":\"maybe\""),
                String::new()
            )
            .is_err()
        );
        assert!(parse_answer(&OK_ANSWER.replace("0.04", "0.40"), String::new()).is_err());
        assert!(parse_answer(r#"{"answers":{}}"#, String::new()).is_err());
    }

    /// On unix the audit line is reserved before the send and holds neither key nor claim.
    #[cfg(unix)]
    #[test]
    fn records_the_transfer_before_sending_and_keeps_the_text_out_of_the_record() {
        let vault = temp_vault("ok");
        let audit_path = model_calls::llm_audit::audit_log_path(&vault);
        let sent = Cell::new(false);
        let judgment = judge_with(
            &vault,
            SAMPLE_REQUEST.trim(),
            "sample-secret",
            |line, post, word| {
                let reserved = fs::read_to_string(&audit_path).unwrap();
                assert!(reserved.contains("\"provider\":\"jev\""));
                assert!(!reserved.contains("\"outcome\""));
                assert_eq!(post.url, URL);
                assert!(
                    post.headers
                        .contains(&("authorization".into(), "Bearer sample-secret".into()))
                );
                sent.set(true);
                answer_with_line(line, post, word, (200, OK_ANSWER))
            },
        )
        .unwrap();
        assert!(sent.get());
        assert_eq!(judgment.choice, "contradicted");
        let log = fs::read_to_string(&audit_path).unwrap();
        let line = model_calls::llm_audit::test_hooks::only_request(&log).to_string();
        assert!(line.contains("\"host\":\"api.typesafe.ai\""));
        assert!(line.contains("\"purpose\":\"judgment\""));
        assert!(line.contains("\"outcome\":\"ok\""));
        assert!(line.contains("\"vaultChars\":0"));
        let typed = "A refund request immediately restores inventory."
            .chars()
            .count()
            + "After refund approval, a stock-restoration job is queued."
                .chars()
                .count();
        assert!(line.contains(&format!("\"promptChars\":{typed}")));
        assert!(line.contains(&model_calls::llm_audit::sha256_hex(SAMPLE_REQUEST.trim())));
        assert!(!line.contains("sample-secret"));
        assert!(!line.contains("restores inventory"));
        fs::remove_dir_all(&vault).ok();
    }

    #[cfg(unix)]
    #[test]
    fn a_refused_key_is_recorded_as_denied_and_returns_no_judgment() {
        let vault = temp_vault("denied");
        let result = judge_with(
            &vault,
            SAMPLE_REQUEST.trim(),
            "sample-secret",
            |line, post, word| answer_with_line(line, post, word, (401, "{}")),
        );
        assert!(result.unwrap_err().starts_with("jev-http-failed"));
        let line = fs::read_to_string(model_calls::llm_audit::audit_log_path(&vault)).unwrap();
        assert!(line.contains("\"outcome\":\"denied\""));
        fs::remove_dir_all(&vault).ok();
    }

    #[cfg(any(unix, windows))]
    #[test]
    fn a_sent_judgment_whose_end_is_not_recorded_is_not_called_unsent() {
        let vault = temp_vault("end-lost");
        let result = judge_with(
            &vault,
            SAMPLE_REQUEST.trim(),
            "sample-secret",
            |line, post, word| {
                model_calls::llm_audit::test_hooks::block_the_end(&vault);
                answer_with_line(line, post, word, (200, OK_ANSWER))
            },
        );
        let failure = result.unwrap_err();
        assert!(failure.starts_with("audit-end-failed: "), "{failure}");
    }

    #[test]
    fn sends_nothing_where_the_record_cannot_be_written() {
        let vault = temp_vault("closed");
        // A file where the log's folder must go blocks the record on every platform.
        fs::write(vault.join(".ontology-atlas"), b"not a folder").unwrap();
        let sent = Cell::new(false);
        let result = judge_with(
            &vault,
            SAMPLE_REQUEST.trim(),
            "sample-secret",
            |line, post, word| {
                sent.set(true);
                answer_with_line(line, post, word, (200, OK_ANSWER))
            },
        );
        assert!(result.unwrap_err().starts_with("audit-blocked:"));
        assert!(!sent.get());
        fs::remove_dir_all(&vault).ok();
    }

    #[test]
    fn an_invalid_request_sends_nothing_and_records_nothing() {
        let vault = temp_vault("invalid");
        let sent = Cell::new(false);
        let result = judge_with(&vault, "{}", "sample-secret", |line, post, word| {
            sent.set(true);
            answer_with_line(line, post, word, (200, OK_ANSWER))
        });
        assert!(result.unwrap_err().starts_with("jev-payload-invalid"));
        assert!(!sent.get());
        assert!(!model_calls::llm_audit::audit_log_path(&vault).exists());
        fs::remove_dir_all(&vault).ok();
    }
}
