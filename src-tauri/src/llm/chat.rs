// The logged send of a model round trip: the address and key header, the audit line before the
// bytes, the send and the finalize. The API-key agent's turn composes its own bodies in Rust
// (`agent_turn/`) and sends through the same lines; `llm_chat` is left for the Library's local
// Compile turn, whose body the WebView still builds, and refuses every named vendor.

mod request;
pub(crate) mod source;

use super::cloud_model::{
    CLOUD_MODEL_REFUSED, has_remote_marker, ollama_api_url, refuse_cloud_name, refuse_shown_remote,
    show_request_body,
};
use super::http::{self, Call, Stop, send_text};
use super::local_endpoint::{
    LOCAL_DEFAULT_BASE_URL, LOCAL_PROVIDER, is_loopback_authority, is_loopback_url,
    normalize_base_url,
};
use super::requests;
use super::verify::{AUTH_DENIED_STATUSES, Target, wrong_target};
use super::{AUDIT_BLOCKED_PREFIX, host_of};
use crate::coded_error::coded;
use crate::llm_audit::{self, AuditDraft, AuditOutcome, AuditScope, AuditToolRef};
use request::{ChatRequest, chat_request, model_placement, validate_model_id};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{Duration, Instant};

/// Models may take tens of seconds on tool calls; [Stop] is the user-side bound
/// and this bounds a hanging socket.
pub(in crate::llm) const CHAT_TIMEOUT: Duration = Duration::from_secs(180);
/// Local retries are free, so fail one round trip sooner than a remote model.
pub(in crate::llm) const LOCAL_CHAT_TIMEOUT: Duration = Duration::from_secs(60);
/// The model check before a local chat answers from the runner's own list.
pub(in crate::llm) const SHOW_TIMEOUT: Duration = Duration::from_secs(20);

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
    timeout: Duration,
    cancellation: &mut tokio::sync::oneshot::Receiver<()>,
) -> Result<ChatEcho, String> {
    send_chat_with_policy(request, timeout, cancellation, false)
}
/// Construction sends source code, so it accepts only this computer and a bounded body; the
/// proxy rule is `Route::for_url`'s, the same for every loopback request.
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
    timeout: Duration,
    cancellation: &mut tokio::sync::oneshot::Receiver<()>,
    construction: bool,
) -> Result<ChatEcho, String> {
    if construction {
        construction_request_policy(request)?;
    }
    let call = Call::post(&request.url, request.body.as_bytes())
        .headers(&request.headers)
        .total(timeout);
    let answer =
        http::send(&call, Stop::Signal(cancellation), None).map_err(|failure| failure.coded())?;
    Ok(ChatEcho {
        status: answer.status,
        body: answer.text(),
    })
}

/// The screen says a loopback chat never leaves this computer; a cloud model copied
/// under a plain name is told apart only by asking Ollama, before anything is sent.
pub(in crate::llm) fn refuse_remote_local_model<S>(
    base_url: &str,
    model: &str,
    show: S,
) -> Result<(), String>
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

/// The `verify` line of a model check: only the model name is sent, so it carries no scope.
pub(in crate::llm) fn verify_draft(url: &str, body: &str) -> AuditDraft {
    AuditDraft {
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
    }
}

/// How a model check ended: `ok` only for a 200.
pub(in crate::llm) fn verify_outcome(
    status: Option<u16>,
    response_chars: usize,
    duration_ms: u64,
) -> AuditOutcome {
    AuditOutcome {
        outcome: if status == Some(200) { "ok" } else { "error" }.into(),
        http_status: status,
        response_chars,
        duration_ms,
    }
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
    let reservation = llm_audit::reserve(vault_dir, verify_draft(url, body))
        .map_err(|error| format!("{AUDIT_BLOCKED_PREFIX}{error}"))?;
    let started = Instant::now();
    let answer = send(url, body);
    let status = answer.as_ref().ok().map(|(status, _)| *status);
    llm_audit::finalize(
        reservation,
        &verify_outcome(
            status,
            answer
                .as_ref()
                .ok()
                .map_or(0, |(_, body)| body.chars().count()),
            started.elapsed().as_millis() as u64,
        ),
    )?;
    answer
}

fn show_over_http(url: &str, body: &str) -> Result<(u16, String), String> {
    let headers = [("content-type".to_string(), "application/json".to_string())];
    let call = Call::post(url, body.as_bytes())
        .headers(&headers)
        .total(SHOW_TIMEOUT);
    send_text(&call, Stop::Never)
}

/// Where one agent round trip goes and what it carries besides its body. No `Debug`: a vendor's
/// headers hold the key.
pub(in crate::llm) struct AgentRoute {
    pub url: String,
    pub headers: Vec<(String, String)>,
    /// The audit line and the screen footer name this host.
    pub host: String,
    /// The model name as checked for where it goes.
    pub model: String,
}

/// The address, headers and checked model of an agent round trip; a cloud model named for this
/// computer is refused here, before anything is recorded or sent.
pub(in crate::llm) fn agent_route(
    provider: &str,
    model: &str,
    target: &Target<'_>,
) -> Result<AgentRoute, String> {
    let ChatRequest { url, headers, .. } = chat_request(provider, model, target, "")?;
    if provider == LOCAL_PROVIDER && is_loopback_url(&url) {
        refuse_cloud_name(model)?;
    }
    Ok(AgentRoute {
        host: host_of(&url).to_string(),
        model: validate_model_id(model, model_placement(provider))?.to_string(),
        url,
        headers,
    })
}

/// The `agent` line of one round trip, before it is sent.
pub(in crate::llm) fn agent_draft(
    provider: &str,
    route: &AgentRoute,
    question: Option<&str>,
    scope: AuditScopeInput,
    body: &str,
) -> AuditDraft {
    AuditDraft {
        v: 1,
        at: llm_audit::now_iso(),
        provider: provider.to_string(),
        host: route.host.clone(),
        model: Some(route.model.clone()),
        purpose: "agent".into(),
        question: question.map(str::to_string),
        scope: AuditScope {
            nodes: scope.nodes,
            prompt_chars: scope.prompt_chars,
            vault_chars: scope.vault_chars,
        },
        // An empty list means "sent with no tools", unlike `None` on connection checks.
        tools: Some(scope.tools),
        // Found in the body by the app, so a reply the scope left out is still here.
        tool_replies: crate::vault_agent_tools::replies_sent_in(body),
        // The only anchor that the bytes sent match the scope the screen showed.
        payload_sha256: llm_audit::sha256_hex(body),
        embed: None,
        download: None,
    }
}

/// How an agent round trip ended: `ok` for 2xx, `denied` for a refused key, `error` for any
/// other status and for no answer, which has no status rather than a made-up 0.
pub(in crate::llm) fn agent_outcome(
    status: Option<u16>,
    response_chars: usize,
    duration_ms: u64,
) -> AuditOutcome {
    let label = match status {
        Some(status) if (200..300).contains(&status) => "ok",
        Some(status) if AUTH_DENIED_STATUSES.contains(&status) => "denied",
        _ => "error",
    };
    AuditOutcome {
        outcome: label.to_string(),
        http_status: status,
        response_chars,
        duration_ms,
    }
}

/// Order is the contract: reserve, send only on success, finalize.
#[expect(
    clippy::too_many_arguments,
    reason = "the command's fields, the audit scope and the send, each used once"
)]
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
    let route = agent_route(provider, model, target)?;
    let draft = agent_draft(provider, &route, question, scope, body);
    let logged_at = draft.at.clone();
    // No recording, no transmission.
    let reservation = llm_audit::reserve(vault_dir, draft)
        .map_err(|error| format!("{AUDIT_BLOCKED_PREFIX}{error}"))?;

    let started = Instant::now();
    let echo = send(&request);
    let duration_ms = started.elapsed().as_millis() as u64;

    let (status, response_body, message) = match echo {
        Ok(ChatEcho { status, body }) => (Some(status), body, None),
        Err(err) => (None, String::new(), Some(err)),
    };
    llm_audit::finalize(
        reservation,
        &agent_outcome(status, response_body.chars().count(), duration_ms),
    )?;

    // No status on network failure; never fabricate a 0.
    if let Some(message) = message {
        return Err(message);
    }

    Ok(LlmChatEcho {
        status: status.unwrap_or_default(),
        body: response_body,
        host: route.host,
        duration_ms,
        logged_at,
    })
}

/// `llm_chat` serves the local Compile turn only: a named vendor is refused before a vault, a
/// ticket or a key is read, so the agent turn is the only chat that reads a provider key.
fn compile_chat_base_url(provider: &str, base_url: Option<String>) -> Result<String, String> {
    if provider != LOCAL_PROVIDER {
        return Err(wrong_target(provider));
    }
    Ok(base_url.unwrap_or_else(|| LOCAL_DEFAULT_BASE_URL.to_string()))
}

/// Only within a turn where the user pressed [Send]; no vault path, no send. The local model only:
/// the API-key agent's turn runs in `agent_turn`.
#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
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
    let base_url = compile_chat_base_url(&provider, base_url)?;
    let mut owned = requests::registry().claim(window.label(), &request_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let vault_dir = crate::git::validate_vault_dir(&vault_path)?;
        refuse_remote_local_model(&base_url, &model, |url, body| {
            show_audited(&vault_dir, url, body, show_over_http)
        })?;
        chat_with(
            LOCAL_PROVIDER,
            &vault_dir,
            &model,
            question.as_deref(),
            &Target::Address {
                base_url: &base_url,
            },
            &body,
            scope,
            |request| send_chat_cancellable(request, LOCAL_CHAT_TIMEOUT, &mut owned.receiver),
        )
    })
    .await
    .map_err(|error| coded("request-failed", error))?
}

/// `show_audited` as the WebView's loop drove it for one recorded model check, with the test's
/// own send, for the agent turn's proof that its lines equal the ones this wrote.
#[cfg(test)]
pub(in crate::llm) fn show_recorded<S>(
    vault_dir: &Path,
    url: &str,
    body: &str,
    send: S,
) -> Result<(u16, String), String>
where
    S: FnOnce(&str, &str) -> Result<(u16, String), String>,
{
    show_audited(vault_dir, url, body, send)
}

/// `chat_with` as the WebView's loop drove it for one recorded send, for the agent turn's proof
/// that its lines equal the ones this wrote (`agent_turn/tests.rs`).
#[cfg(test)]
#[expect(
    clippy::too_many_arguments,
    reason = "the arguments of `chat_with`, which it drives"
)]
pub(in crate::llm) fn chat_with_recorded<S>(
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
    S: FnOnce(&str, &[(String, String)], &str) -> Result<(u16, String), String>,
{
    chat_with(
        provider,
        vault_dir,
        model,
        question,
        target,
        body,
        scope,
        |request| {
            send(&request.url, &request.headers, &request.body)
                .map(|(status, body)| ChatEcho { status, body })
        },
    )
}

#[cfg(test)]
mod tests;
