// What a logged chat is made of: the address and key header, the audit line before the bytes, the
// send and the end. Every body is composed in Rust. The agent panel's turn and Compile's
// (`agent_turn/`) use the pieces; `source.rs` sends one briefing through `chat_with`.

mod request;
pub mod source;

use super::address::{Address, host_of};
use super::cloud_model::{
    CLOUD_MODEL_REFUSED, Shown, has_remote_marker, ollama_api_url, refuse_cloud_name,
    show_request_body, shown_placement,
};
use super::http::{self, Call, Stop, send_text};
use super::local_endpoint::{
    LOCAL_PROVIDER, is_loopback_authority, is_loopback_url, normalize_base_url,
};
use super::logged::AUDIT_BLOCKED_PREFIX;
use super::provider_name::ProviderName;
use super::requests::Request;
use super::verify::{AUTH_DENIED_STATUSES, Target};
use crate::llm_audit::{
    self, AuditDraft, AuditEnd, AuditOutcome, AuditPurpose, AuditScope, AuditToolRef,
    AuditToolReply,
};
use atlas_contract::coded_error::coded;
pub use request::RequestRefusal;
use request::{ChatRequest, chat_request, model_placement, validate_model_id};
use serde::Serialize;
use std::path::Path;
use std::time::{Duration, Instant};

/// Models may take tens of seconds on tool calls; [Stop] is the user-side bound
/// and this bounds a hanging socket.
pub const CHAT_TIMEOUT: Duration = Duration::from_secs(180);
/// Local retries are free, so fail one round trip sooner than a remote model.
pub const LOCAL_CHAT_TIMEOUT: Duration = Duration::from_secs(60);
/// The model check before a local chat answers from the runner's own list.
pub const SHOW_TIMEOUT: Duration = Duration::from_secs(20);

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

/// What one body carries, counted by the Rust that composed it. Not `Deserialize`: no page may
/// declare one.
#[derive(Debug)]
pub struct AuditScopeInput {
    pub nodes: Vec<String>,
    pub prompt_chars: usize,
    pub vault_chars: usize,
    pub tools: Vec<AuditToolRef>,
}

/// A briefing sends source records, so it accepts only this computer and a bounded body; the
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
fn send_chat(
    request: &ChatRequest,
    timeout: Duration,
    cancellation: &mut tokio::sync::oneshot::Receiver<()>,
) -> Result<ChatEcho, String> {
    construction_request_policy(request)?;
    let address = Address::read(&request.url)?;
    let call = Call::post(&address, request.body.as_bytes())
        .headers(&request.headers)
        .total(timeout);
    #[expect(
        clippy::disallowed_methods,
        reason = "a send inside `llm`, whose caller answers for the line"
    )]
    let answer =
        http::send(&call, Stop::Signal(cancellation), None).map_err(|failure| failure.coded())?;
    Ok(ChatEcho {
        status: answer.status,
        body: answer.text(),
    })
}

/// Why a local model was not asked: `E` is how the model check itself failed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LocalModelRefusal<E> {
    /// The address could not be read, as its code.
    Address(String),
    /// The model runs on the runner's servers.
    CloudModel,
    /// The runner did not confirm where the model runs.
    Unconfirmed,
    /// The model check itself failed.
    Check(E),
}

/// The screen says a loopback chat never leaves this computer; a cloud model copied
/// under a plain name is told apart only by asking Ollama, before anything is sent.
pub fn refuse_remote_local_model<S, E>(
    base_url: &str,
    model: &str,
    show: S,
) -> Result<(), LocalModelRefusal<E>>
where
    S: FnOnce(&str, &str) -> Result<(u16, String), E>,
{
    let base = normalize_base_url(base_url).map_err(LocalModelRefusal::Address)?;
    if !is_loopback_url(&base) {
        return Ok(());
    }
    if refuse_cloud_name(model).is_err() {
        return Err(LocalModelRefusal::CloudModel);
    }
    let url = ollama_api_url(&base, "show");
    let (status, body) =
        show(&url, &show_request_body(model.trim())).map_err(LocalModelRefusal::Check)?;
    match shown_placement(status, &body) {
        Shown::OnThisComputer => Ok(()),
        Shown::Remote => Err(LocalModelRefusal::CloudModel),
        Shown::Unconfirmed => Err(LocalModelRefusal::Unconfirmed),
    }
}

/// The `verify` line of a model check: only the model name is sent, so it carries no scope.
pub fn verify_draft(url: &str, body: &str) -> AuditDraft {
    AuditDraft {
        v: 1,
        at: llm_audit::now_iso(),
        provider: LOCAL_PROVIDER.into(),
        host: host_of(url),
        model: None,
        purpose: AuditPurpose::Verify,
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
pub fn verify_outcome(
    status: Option<u16>,
    response_chars: usize,
    duration_ms: u64,
) -> AuditOutcome {
    AuditOutcome {
        outcome: if status == Some(200) {
            AuditEnd::Ok
        } else {
            AuditEnd::Error
        },
        http_status: status,
        response_chars,
        duration_ms,
    }
}

/// Where one agent round trip goes and what it carries besides its body. No `Debug`: a vendor's
/// headers hold the key.
pub struct AgentRoute {
    pub url: String,
    pub headers: Vec<(String, String)>,
    /// The audit line and the screen footer name this host.
    pub host: String,
    /// The model name as checked for where it goes.
    pub model: String,
}

/// The address, headers and checked model of an agent round trip; a cloud model named for this
/// computer is refused here, before anything is recorded or sent.
pub fn agent_route(
    provider: ProviderName,
    model: &str,
    target: &Target<'_>,
) -> Result<AgentRoute, RequestRefusal> {
    let ChatRequest { url, headers, .. } = chat_request(provider, model, target, "")?;
    let on_this_computer = match provider {
        ProviderName::Local => is_loopback_url(&url),
        ProviderName::Anthropic | ProviderName::Openai | ProviderName::Gemini => false,
    };
    if on_this_computer && refuse_cloud_name(model).is_err() {
        return Err(RequestRefusal::CloudModel);
    }
    Ok(AgentRoute {
        host: host_of(&url),
        model: validate_model_id(model, model_placement(provider))?.to_string(),
        url,
        headers,
    })
}

/// Every tool reply a body carries, for its audit line. Only the owner of the tools knows them.
pub type RepliesIn<'a> = &'a dyn Fn(&str) -> Vec<AuditToolReply>;

/// The `agent` line of one round trip, before it is sent. It finds the tool replies in the body
/// itself, so none is left out by a caller.
pub fn agent_draft(
    provider: ProviderName,
    route: &AgentRoute,
    question: Option<&str>,
    scope: AuditScopeInput,
    body: &str,
    replies_in: RepliesIn<'_>,
) -> AuditDraft {
    AuditDraft {
        v: 1,
        at: llm_audit::now_iso(),
        provider: provider.word().to_string(),
        host: route.host.clone(),
        model: Some(route.model.clone()),
        purpose: AuditPurpose::Agent,
        question: question.map(str::to_string),
        scope: AuditScope {
            nodes: scope.nodes,
            prompt_chars: scope.prompt_chars,
            vault_chars: scope.vault_chars,
        },
        // An empty list means "sent with no tools", unlike `None` on connection checks.
        tools: Some(scope.tools),
        tool_replies: replies_in(body),
        // The only anchor that the bytes sent match the scope the screen showed.
        payload_sha256: llm_audit::sha256_hex(body),
        embed: None,
        download: None,
    }
}

/// How an agent round trip ended: `ok` for 2xx, `denied` for a refused key, `error` for any
/// other status and for no answer, which has no status rather than a made-up 0.
pub fn agent_outcome(status: Option<u16>, response_chars: usize, duration_ms: u64) -> AuditOutcome {
    let label = match status {
        Some(status) if (200..300).contains(&status) => AuditEnd::Ok,
        Some(status) if AUTH_DENIED_STATUSES.contains(&status) => AuditEnd::Denied,
        _ => AuditEnd::Error,
    };
    AuditOutcome {
        outcome: label,
        http_status: status,
        response_chars,
        duration_ms,
    }
}

/// Order is the contract: reserve, send only on success, record the end.
#[expect(
    clippy::too_many_arguments,
    reason = "the command's fields, the audit scope and the send, each used once"
)]
fn chat_with<S>(
    provider: ProviderName,
    vault_dir: &Path,
    model: &str,
    question: Option<&str>,
    target: &Target<'_>,
    body: &str,
    scope: AuditScopeInput,
    replies_in: RepliesIn<'_>,
    send: S,
) -> Result<LlmChatEcho, String>
where
    S: FnOnce(&ChatRequest) -> Result<ChatEcho, String>,
{
    let request = chat_request(provider, model, target, body)?;
    let route = agent_route(provider, model, target)?;
    let draft = agent_draft(provider, &route, question, scope, body, replies_in);
    let logged_at = draft.at.clone();
    // No recording, no transmission.
    let reservation = llm_audit::reserve(vault_dir, draft, llm_audit::START_WAIT)
        .map_err(|error| format!("{AUDIT_BLOCKED_PREFIX}{error}"))?;

    let started = Instant::now();
    let echo = send(&request);
    let duration_ms = llm_audit::elapsed_ms(started);

    let (status, response_body, message) = match echo {
        Ok(ChatEcho { status, body }) => (Some(status), body, None),
        Err(err) => (None, String::new(), Some(err)),
    };
    llm_audit::record_end(
        reservation,
        &agent_outcome(status, response_body.chars().count(), duration_ms),
        llm_audit::END_WAIT,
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

/// [`chat_with`] with `answer` in the network's place, for the tests of what the app's tools find in
/// a body. Nothing is sent.
#[cfg(feature = "test-hooks")]
#[expect(clippy::too_many_arguments, reason = "the arguments of `chat_with`")]
pub fn chat_answered(
    provider: ProviderName,
    vault_dir: &Path,
    model: &str,
    question: Option<&str>,
    target: &Target<'_>,
    body: &str,
    scope: AuditScopeInput,
    replies_in: RepliesIn<'_>,
    answer: impl FnOnce() -> (u16, String),
) -> Result<LlmChatEcho, String> {
    chat_with(
        provider,
        vault_dir,
        model,
        question,
        target,
        body,
        scope,
        replies_in,
        |_| {
            let (status, body) = answer();
            Ok(ChatEcho { status, body })
        },
    )
}

#[cfg(test)]
mod tests;
