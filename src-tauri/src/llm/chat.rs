// Rust owns confidentiality, transmission and audit only; the WebView builds
// bodies, parses responses and owns the loop, one command call per round trip.

mod request;
pub(crate) mod source;

use super::cloud_model::{
    has_remote_marker, ollama_api_url, refuse_cloud_name, refuse_shown_remote, show_request_body,
    CLOUD_MODEL_REFUSED,
};
use super::curl::{
    curl_argv, curl_argv_with_timeout, curl_command, curl_config_for, interpret_curl_output,
    run_curl, TIMED_OUT_PREFIX,
};
use super::http_output;
use super::local_endpoint::{
    is_loopback_authority, is_loopback_url, normalize_base_url, LOCAL_DEFAULT_BASE_URL,
    LOCAL_PROVIDER,
};
use super::requests;
use super::verify::{wrong_target, Target, AUTH_DENIED_STATUSES};
use super::{host_of, AUDIT_BLOCKED_PREFIX};
use crate::coded_error::coded;
use crate::llm_audit::{self, AuditDraft, AuditOutcome, AuditScope, AuditToolRef};
use crate::secrets;
use request::{chat_request, curl_chat_config, model_placement, validate_model_id, ChatRequest};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Instant;

/// Models may take tens of seconds on tool calls; [Stop] is the user-side bound
/// and this bounds a hanging socket.
const CHAT_TIMEOUT_SECONDS: &str = "180";
/// Local retries are free, so fail one round trip sooner than a remote model.
const LOCAL_CHAT_TIMEOUT_SECONDS: &str = "60";

/// The body is returned for normalization; only its length is logged.
struct ChatEcho {
    pub status: u16,
    pub body: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmChatEcho {
    pub status: u16,
    pub body: String,
    /// The screen footer and audit line state the same value.
    pub host: String,
    pub duration_ms: u64,
    pub logged_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditScopeInput {
    #[serde(default)]
    pub nodes: Vec<String>,
    #[serde(default)]
    pub prompt_chars: usize,
    #[serde(default)]
    pub vault_chars: usize,
    #[serde(default)]
    pub tools: Vec<AuditToolRef>,
}

fn send_chat_cancellable(
    request: &ChatRequest,
    timeout: &'static str,
    cancellation: &mut tokio::sync::oneshot::Receiver<()>,
) -> Result<ChatEcho, String> {
    send_chat_with_policy(request, timeout, cancellation, false)
}
/// Construction sends source code, so it accepts only this computer and a bounded body; the
/// proxy rule is `curl_command`'s, the same for every loopback request.
fn construction_request_policy(request: &ChatRequest) -> Result<(), String> {
    let endpoint = normalize_base_url(&request.url)?;
    if !is_loopback_url(&endpoint) {
        return Err(coded("construction-loopback-required", ""));
    }
    if request.body.len() > 64 * 1024 {
        return Err(coded("construction-request-limit", ""));
    }
    Ok(())
}
fn send_chat_with_policy(
    request: &ChatRequest,
    timeout: &'static str,
    cancellation: &mut tokio::sync::oneshot::Receiver<()>,
    construction: bool,
) -> Result<ChatEcho, String> {
    if construction {
        construction_request_policy(request)?;
    }
    let command = curl_command(curl_argv_with_timeout(timeout), &request.url);
    let config = curl_chat_config(request);
    let output = tauri::async_runtime::block_on(http_output::capture_cancelled(
        command,
        config.as_bytes(),
        cancellation,
    ))
    .map_err(|error| match error {
        http_output::CaptureError::Request(error) => coded("request-failed", error),
        http_output::CaptureError::Response(error) => coded("no-response", error),
        http_output::CaptureError::Cancelled => coded("cancelled", ""),
        // A chat capture has no deadline of its own; curl's `--max-time` bounds it.
        http_output::CaptureError::TimedOut => format!("{TIMED_OUT_PREFIX} capture deadline"),
    })?;
    let (status, body) = interpret_curl_output(
        output.status.code(),
        output.status.success(),
        &String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr).trim(),
    )?;
    Ok(ChatEcho { status, body })
}

/// The screen says a loopback chat never leaves this computer; a cloud model copied
/// under a plain name is told apart only by asking Ollama, before anything is sent.
fn refuse_remote_local_model<S>(base_url: &str, model: &str, show: S) -> Result<(), String>
where
    S: FnOnce(&str, &str) -> Result<(u16, String), String>,
{
    let base = normalize_base_url(base_url)?;
    if !is_loopback_url(&base) {
        return Ok(());
    }
    refuse_cloud_name(model)?;
    let url = ollama_api_url(&base, "show");
    let (status, body) = show(&url, &show_request_body(model.trim()))?;
    refuse_shown_remote(status, &body)
}

/// The model check, recorded like every request Atlas makes to a model server: a `verify` line
/// carrying only the model name is reserved before it is sent and finalized with its answer.
fn show_audited<S>(
    vault_dir: &Path,
    url: &str,
    body: &str,
    send: S,
) -> Result<(u16, String), String>
where
    S: FnOnce(&str, &str) -> Result<(u16, String), String>,
{
    let draft = AuditDraft {
        v: 1,
        at: llm_audit::now_iso(),
        provider: LOCAL_PROVIDER.into(),
        host: host_of(url).into(),
        model: None,
        purpose: "verify".into(),
        question: None,
        scope: AuditScope {
            nodes: vec![],
            prompt_chars: body.chars().count(),
            vault_chars: 0,
        },
        tools: None,
        tool_replies: Vec::new(),
        payload_sha256: llm_audit::sha256_hex(body),
        embed: None,
        download: None,
    };
    let reservation = llm_audit::reserve(vault_dir, draft)
        .map_err(|error| format!("{AUDIT_BLOCKED_PREFIX}{error}"))?;
    let started = Instant::now();
    let answer = send(url, body);
    let status = answer.as_ref().ok().map(|(status, _)| *status);
    llm_audit::finalize(
        reservation,
        &AuditOutcome {
            outcome: if status == Some(200) { "ok" } else { "error" }.into(),
            http_status: status,
            response_chars: answer
                .as_ref()
                .ok()
                .map_or(0, |(_, body)| body.chars().count()),
            duration_ms: started.elapsed().as_millis() as u64,
        },
    )?;
    answer
}

fn show_via_curl(url: &str, body: &str) -> Result<(u16, String), String> {
    let headers = [("content-type".to_string(), "application/json".to_string())];
    run_curl(
        curl_argv(),
        url,
        &curl_config_for(url, &headers, Some(body)),
    )
}

/// Order is the contract: reserve, send only on success, finalize.
#[allow(clippy::too_many_arguments)]
fn chat_with<S>(
    provider: &str,
    vault_dir: &Path,
    model: &str,
    question: Option<&str>,
    target: &Target<'_>,
    body: &str,
    scope: AuditScopeInput,
    send: S,
) -> Result<LlmChatEcho, String>
where
    S: FnOnce(&ChatRequest) -> Result<ChatEcho, String>,
{
    let request = chat_request(provider, model, target, body)?;
    if provider == LOCAL_PROVIDER && is_loopback_url(&request.url) {
        refuse_cloud_name(model)?;
    }
    let host = host_of(&request.url).to_string();
    let logged_at = llm_audit::now_iso();
    let draft = AuditDraft {
        v: 1,
        at: logged_at.clone(),
        provider: provider.to_string(),
        host: host.clone(),
        model: Some(validate_model_id(model, model_placement(provider))?.to_string()),
        purpose: "agent".into(),
        question: question.map(str::to_string),
        scope: AuditScope {
            nodes: scope.nodes,
            prompt_chars: scope.prompt_chars,
            vault_chars: scope.vault_chars,
        },
        // An empty list means "sent with no tools", unlike `None` on connection checks.
        tools: Some(scope.tools),
        // Found in the body by the app, so a reply the WebView left out of `scope` is still here.
        tool_replies: crate::vault_agent_tools::replies_sent_in(body),
        // The only anchor that the bytes sent match the scope the screen showed.
        payload_sha256: llm_audit::sha256_hex(body),
        embed: None,
        download: None,
    };
    // No recording, no transmission.
    let reservation = llm_audit::reserve(vault_dir, draft)
        .map_err(|error| format!("{AUDIT_BLOCKED_PREFIX}{error}"))?;

    let started = Instant::now();
    let echo = send(&request);
    let duration_ms = started.elapsed().as_millis() as u64;

    let (outcome, status, response_body, message) = match echo {
        Ok(ChatEcho { status, body }) => {
            let label = if (200..300).contains(&status) {
                "ok"
            } else if AUTH_DENIED_STATUSES.contains(&status) {
                "denied"
            } else {
                "error"
            };
            (label, Some(status), body, None)
        }
        Err(err) => ("error", None, String::new(), Some(err)),
    };

    llm_audit::finalize(
        reservation,
        &AuditOutcome {
            outcome: outcome.to_string(),
            http_status: status,
            response_chars: response_body.chars().count(),
            duration_ms,
        },
    )?;

    // No status on network failure; never fabricate a 0.
    if let Some(message) = message {
        return Err(message);
    }

    Ok(LlmChatEcho {
        status: status.unwrap_or_default(),
        body: response_body,
        host,
        duration_ms,
        logged_at,
    })
}

/// Only within a turn where the user pressed [Send]; no vault path, no send.
// Each argument is a named field of the command the WebView sends, so they cannot be bundled.
#[allow(clippy::too_many_arguments)]
#[tauri::command(async)]
pub async fn llm_chat(
    window: tauri::WebviewWindow,
    request_id: String,
    provider: String,
    vault_path: String,
    model: String,
    question: Option<String>,
    body: String,
    scope: AuditScopeInput,
    base_url: Option<String>,
) -> Result<LlmChatEcho, String> {
    let mut owned = requests::registry().claim(window.label(), &request_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let vault_dir = crate::git::validate_vault_dir(&vault_path)?;
        if provider == LOCAL_PROVIDER {
            let base_url = base_url.unwrap_or_else(|| LOCAL_DEFAULT_BASE_URL.to_string());
            refuse_remote_local_model(&base_url, &model, |url, body| {
                show_audited(&vault_dir, url, body, show_via_curl)
            })?;
            return chat_with(
                LOCAL_PROVIDER,
                &vault_dir,
                &model,
                question.as_deref(),
                &Target::Address {
                    base_url: &base_url,
                },
                &body,
                scope,
                |request| {
                    send_chat_cancellable(request, LOCAL_CHAT_TIMEOUT_SECONDS, &mut owned.receiver)
                },
            );
        }
        if base_url.is_some() {
            return Err(wrong_target(&provider));
        }
        let known = secrets::validate_provider(&provider)?;
        let secret = secrets::read_secret(known)?;
        chat_with(
            known,
            &vault_dir,
            &model,
            question.as_deref(),
            &Target::Vendor { secret: &secret },
            &body,
            scope,
            |request| send_chat_cancellable(request, CHAT_TIMEOUT_SECONDS, &mut owned.receiver),
        )
    })
    .await
    .map_err(|error| coded("request-failed", error))?
}

#[cfg(test)]
mod tests;
